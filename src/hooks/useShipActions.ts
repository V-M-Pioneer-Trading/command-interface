import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { agentService } from "../api/agentService";
import type { Contract, Ship } from "../api/agentService";
import { ApiError, WriteTimeoutError, refreshIfTimedOut } from "../api/client";
import { fleetService, type FlightMode, type RefineProduct, type ShipSurvey } from "../api/fleetService";
import type { KnownSystemsResponse } from "../api/navigationService";
import { navigate } from "../routing/route";
import { useAlerts } from "../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../context/OperatorContext";
import { nonEmpty } from "../utils/nonEmpty";
import { navigateShip } from "./navigateShip";
import { useShipInBatch } from "./useShipInBatch";
import { holdSupply } from "./purchaseHold";
import { handLocked, ON_AUTOPILOT_REASON } from "./handLock";
import { holdPress, NEGOTIATE_HOLD, settlePress } from "./pressGuard";
import { useAutopilotStatusQuery, useShipTaskQuery } from "./queries";
import { queryKeys } from "./queryKeys";
import { listed, resultKey, resultText, type WorkResults } from "./workResults";

/** Everything the ship panels can do to one ship. Each kind is one service call (a `navigate` with `orbitFirst` is orbit, then navigate; with a `flightMode` the mode is set between the two); the ones that spend credits are `sell`, `buy` and the four outfitting kinds (the game's modification fee; `name` is only for the alert). */
export type ShipAction =
  | { kind: "orbit" }
  | { kind: "dock" }
  | { kind: "navigate"; waypointSymbol: string; orbitFirst?: boolean; flightMode?: FlightMode }
  | { kind: "refuel" }
  | { kind: "extract" }
  | { kind: "extractWithSurvey"; survey: ShipSurvey }
  | { kind: "survey" }
  | { kind: "jump" | "warp"; waypointSymbol: string }
  | { kind: "sell"; tradeSymbol: string; units: number }
  | { kind: "buy"; tradeSymbol: string; units: number }
  | { kind: "deliver"; contractId: string; tradeSymbol: string; units: number }
  | { kind: "jettison"; tradeSymbol: string; units: number }
  | { kind: "negotiate" }
  | { kind: "siphon" | "scanSystems" | "scanWaypoints" | "scanShips" | "chart" | "repair" | "scrap" }
  | { kind: "refine"; produce: RefineProduct }
  | { kind: "transfer"; targetShipSymbol: string; tradeSymbol: string; units: number }
  | { kind: "installMount" | "removeMount" | "installModule" | "removeModule"; symbol: string; name?: string }
  /** Goods from the hold to the construction site at `waypointSymbol` (meta#521). `siteReadAt` is the site the press was made on. */
  | { kind: "supply"; waypointSymbol: string; tradeSymbol: string; units: number; siteReadAt: string };

export interface ActionResult {
  /** What an extract or a siphon yielded ("3 IRON_ORE"), for the Work card. */
  yielded?: string | undefined;
  refuelUnits?: number | undefined;
  surveys?: ShipSurvey[] | undefined;
  /** The fee the game charged for an outfitting action (`transaction.totalPrice`). */
  fee?: number | undefined;
  /** The antimatter a jump bought (`transaction`), for the alert. */
  /** The offer a negotiate created, for the alert and the contracts copy. */
  contract?: Contract | undefined;
  jumpCost?: { units?: number | undefined; pricePerUnit?: number | undefined; totalPrice?: number | undefined } | undefined;
  /** The symbols a scan returned (systems, waypoints or ships), for the alert. */
  found?: string[] | undefined;
  /** The credits a chart paid (`transaction.totalPrice`) and the waypoint it charted. */
  chartReward?: number | undefined;
  chartedWaypoint?: string | undefined;
  /** The credits a repair cost or a scrap paid (`transaction.totalPrice`). */
  paid?: number | undefined;
  /** What a refine produced, for the alert. */
  produced?: string | undefined;
}

const OUTFITTING: ReadonlySet<ShipAction["kind"]> = new Set(["installMount", "removeMount", "installModule", "removeModule"]);
// Chart pays credits, repair costs them, scrap pays them: the agent copy is re-read after each.
const SPENDING: ReadonlySet<ShipAction["kind"]> = new Set(["refuel", "sell", "buy", "jump", "chart", "repair", "scrap", ...OUTFITTING]);

const symbolsOf = (list: readonly { symbol?: string | undefined }[] | undefined): string[] => (list ?? []).flatMap((x) => (x.symbol === undefined ? [] : [x.symbol]));

/** "3 IRON_ORE" from the yield of an extract or a siphon, undefined when the answer has none. */
const yieldWords = (y: { symbol?: string; units?: number } | undefined): string | undefined =>
  y?.symbol === undefined ? undefined : `${String(y.units ?? 0)} ${y.symbol}`;

/** The fee of an outfitting answer. */
const feeOf = (res: { data?: { transaction?: { totalPrice?: number } } }): ActionResult => ({ fee: res.data?.transaction?.totalPrice });

/** Boundary: the fleet spec's contract has every field optional; the contracts copy (and `contractGroups`) needs the whole one, else it is not added. */
function wholeContract(raw: unknown): Contract | undefined {
  const c = raw as { id?: unknown; deadlineToAccept?: unknown; terms?: { deadline?: unknown; payment?: unknown } } | null | undefined;
  const whole = typeof c?.id === "string" && typeof c.deadlineToAccept === "string" && typeof c.terms?.deadline === "string" && typeof c.terms.payment === "object";
  return whole ? (raw as Contract) : undefined;
}

const FAILURE_TEXT: Partial<Record<ShipAction["kind"], string>> = {
  deliver: "Delivery failed",
  survey: "Survey failed",
};

/** What a `blocked` reason says when there is no ship, or nobody signed in. */
const NO_SHIP_REASON = "No ship selected";
const BUSY_REASON = "Another action is running";

/**
 * The ship actions of one ship, for every screen that offers them (Overview's detail panel, the Ship section).
 *
 * `act(action)` pins `symbol` into the mutation variables at the moment of the call: the API call, the invalidation
 * and the survey tag all use that symbol, never a later selection or hash. It does nothing while `blocked`.
 * One action runs at a time. `blocked` is the first reason, or null: no ship, signed out, no `fleet:control`, the
 * ship is on autopilot (`handLocked`), an action in flight. `pending` names the running action's kind.
 *
 * Surveys live in the query cache per ship (never stale, never collected): a survey taken on one screen is
 * still there on the other, and a component remount does not lose it.
 */
export function useShipActions(symbol: string | null) {
  const operator = useOperator();
  const { getToken } = operator;
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();

  // The lock reads the two public autopilot reads every screen already polls (the same cache entries).
  const { data: snapshot } = useAutopilotStatusQuery();
  const taskQuery = useShipTaskQuery(symbol ?? "");
  const locked = handLocked(snapshot, taskQuery.status === "success" ? taskQuery.data : undefined);

  const { data: surveys } = useQuery<ShipSurvey[]>({
    queryKey: queryKeys.surveys(symbol),
    queryFn: () => [],
    initialData: [],
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  // The ships copy carries each ship's cargo and cooldown (meta#199), so one read is the whole refresh.
  const invalidateShip = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ships() });
  };
  /** An outfitting call moves the parts, the hold and the credits, nothing else: no cooldown. */
  const invalidateOutfit = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ships() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.agent() });
  };
  const invalidateAgent = () => void queryClient.invalidateQueries({ queryKey: queryKeys.agent() });
  /** A chart or waypoint scan changed the stored waypoints of the ship's system. Re-read them only when that system is charted (a store hit): otherwise the read would start a game walk. */
  const invalidateWaypointsOfChartedSystem = (shipSymbol: string) => {
    const systemSymbol = queryClient.getQueryData<Ship[]>(queryKeys.ships())?.find((s) => s.symbol === shipSymbol)?.nav.systemSymbol;
    if (systemSymbol === undefined) return;
    const known = queryClient.getQueryData<KnownSystemsResponse>(queryKeys.knownSystems())?.data;
    if (known?.find((s) => s.symbol === systemSymbol)?.charted !== true) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.systemWaypoints(systemSymbol) });
  };

  /**
   * What a finished call re-reads, shared by success and by a timed-out write (meta#345: it may have landed). Negotiate holds
   * its button from the settle until a contracts read that started after it has answered (`pressGuard`).
   */
  const refreshAfter = (action: ShipAction) => {
    const { kind } = action;
    // The stored site too: the supply's answer updated it (or the game's refusal means it is out of date).
    if (action.kind === "supply") void queryClient.invalidateQueries({ queryKey: queryKeys.construction(action.waypointSymbol) });
    if (action.kind === "supply") void queryClient.invalidateQueries({ queryKey: queryKeys.constructionProject() });
    if (kind === "negotiate") {
      holdPress(NEGOTIATE_HOLD);
      settlePress(NEGOTIATE_HOLD);
      void queryClient.invalidateQueries({ queryKey: queryKeys.contracts() });
    }
    if (OUTFITTING.has(kind)) {
      invalidateOutfit();
    } else if (kind === "scrap") {
      // The ship is gone: the success path removes it from the ships cache itself, with no ships read.
      invalidateAgent();
    } else {
      invalidateShip();
      if (SPENDING.has(kind)) invalidateAgent();
    }
    if (kind === "deliver") void queryClient.invalidateQueries({ queryKey: queryKeys.contracts() });
  };

  const mutation = useMutation({
    mutationKey: queryKeys.shipAction(symbol),
    mutationFn: async ({ symbol: shipSymbol, action }: { symbol: string; action: ShipAction }): Promise<ActionResult> => {
      const token = await getToken();
      switch (action.kind) {
        case "orbit":
          await fleetService.orbit(shipSymbol, token);
          return {};
        case "dock":
          await fleetService.dock(shipSymbol, token);
          return {};
        case "navigate":
          await navigateShip(shipSymbol, action.waypointSymbol, action.orbitFirst === true, token, action.flightMode);
          return {};
        case "refuel": {
          const res = await fleetService.refuel(shipSymbol, token);
          return { refuelUnits: res.data?.transaction?.units };
        }
        case "jump": {
          const res = await fleetService.jump(shipSymbol, action.waypointSymbol, token);
          return { jumpCost: res.data?.transaction };
        }
        case "warp":
          await fleetService.warp(shipSymbol, action.waypointSymbol, token);
          return {};
        case "extract":
          return { yielded: yieldWords((await fleetService.extract(shipSymbol, token)).data?.extraction?.yield) };
        case "extractWithSurvey":
          return { yielded: yieldWords((await fleetService.extractWithSurvey(shipSymbol, action.survey, token)).data?.extraction?.yield) };
        case "survey": {
          const res = await fleetService.survey(shipSymbol, token);
          return { surveys: res.data?.surveys ?? [] };
        }
        case "sell":
          await agentService.sell(shipSymbol, action.tradeSymbol, action.units, token);
          return {};
        case "buy":
          await agentService.purchaseCargo(shipSymbol, action.tradeSymbol, action.units, token);
          return {};
        case "deliver":
          await fleetService.deliverContract(action.contractId, shipSymbol, action.tradeSymbol, action.units, token);
          return {};
        case "transfer":
          await fleetService.transferCargo(shipSymbol, action.tradeSymbol, action.units, action.targetShipSymbol, token);
          return {};
        case "jettison":
          await fleetService.jettison(shipSymbol, action.tradeSymbol, action.units, token);
          return {};
        case "supply":
          await fleetService.supplyConstruction(shipSymbol, action.waypointSymbol, action.tradeSymbol, action.units, token);
          return {};
        case "negotiate": {
          const res = await fleetService.negotiateContract(shipSymbol, token);
          return { contract: wholeContract(res.data?.contract) };
        }
        case "siphon":
          return { yielded: yieldWords((await fleetService.siphon(shipSymbol, token)).data?.siphon?.yield) };
        case "refine": {
          const res = await fleetService.refine(shipSymbol, action.produce, token);
          const made = (res.data?.produced ?? []).map((p) => `${String(p.units ?? 0)} ${p.tradeSymbol ?? "?"}`);
          return { produced: made.length === 0 ? undefined : made.join(", ") };
        }
        case "scanSystems":
          return { found: symbolsOf((await fleetService.scanSystems(shipSymbol, token)).data?.systems) };
        case "scanWaypoints":
          return { found: symbolsOf((await fleetService.scanWaypoints(shipSymbol, token)).data?.waypoints) };
        case "scanShips":
          return { found: symbolsOf((await fleetService.scanShips(shipSymbol, token)).data?.ships) };
        case "chart": {
          const res = await fleetService.chart(shipSymbol, token);
          return {
            chartReward: res.data?.transaction?.totalPrice,
            chartedWaypoint: res.data?.chart?.waypointSymbol ?? res.data?.waypoint?.symbol,
          };
        }
        case "repair":
          return { paid: (await fleetService.repair(shipSymbol, token)).data?.transaction?.totalPrice };
        case "scrap":
          return { paid: (await fleetService.scrap(shipSymbol, token)).data?.transaction?.totalPrice };
        case "installMount":
          return feeOf(await fleetService.installMount(shipSymbol, action.symbol, token));
        case "removeMount":
          return feeOf(await fleetService.removeMount(shipSymbol, action.symbol, token));
        case "installModule":
          return feeOf(await fleetService.installModule(shipSymbol, action.symbol, token));
        case "removeModule":
          return feeOf(await fleetService.removeModule(shipSymbol, action.symbol, token));
      }
    },
    onSuccess: async (result, { symbol: shipSymbol, action }) => {
      // The Work card's last result: kept in the cache, not in a tool's state, so it survives a tool switch mid-action.
      const text = resultText(action, result);
      if (text !== undefined) queryClient.setQueryData<WorkResults>(queryKeys.workResults(shipSymbol), (prev) => ({ ...prev, [resultKey(action.kind)]: text }));
      if (action.kind === "refuel") {
        const units = result.refuelUnits;
        if (units === 0) {
          pushAlert("Tank already full (or ship has no fuel tank) — nothing to refuel", { severity: "info" });
        } else if (units !== undefined && units > 0) {
          pushAlert(`Refueled ${String(units)} units`, { severity: "info", timeoutMs: 3000 });
        }
      }
      // From here, not the dialog's `onDone`: the copy moves the ship, the map drops the pick and the dialog unmounts.
      if (action.kind === "jump") {
        const { units, pricePerUnit, totalPrice } = result.jumpCost ?? {};
        const cost =
          totalPrice === undefined
            ? ""
            : ` · antimatter ${units === undefined ? "" : `${String(units)} × `}${pricePerUnit === undefined ? "" : `${pricePerUnit.toLocaleString()} = `}${totalPrice.toLocaleString()} credits`;
        pushAlert(`${shipSymbol} jumped to ${action.waypointSymbol}${cost}`, { severity: "info", timeoutMs: 8000 });
      }
      if (action.kind === "negotiate") {
        const c = result.contract;
        pushAlert(
          c === undefined
            ? `${shipSymbol} negotiated a new contract`
            : `${shipSymbol} negotiated contract ${c.id.slice(0, 8)} · ${c.type} · ${c.factionSymbol}`,
          { severity: "info", timeoutMs: 8000 },
        );
        // The offer shows at once; the stored copy is re-read right after.
        if (c !== undefined) queryClient.setQueryData<Contract[]>(queryKeys.contracts(), (prev) => (prev === undefined ? prev : [...prev, c]));
      }
      if (action.kind === "survey") {
        queryClient.setQueryData<ShipSurvey[]>(queryKeys.surveys(shipSymbol), (prev) => [
          ...(prev ?? []),
          ...(result.surveys ?? []),
        ]);
      }
      if (action.kind === "installMount" || action.kind === "removeMount" || action.kind === "installModule" || action.kind === "removeModule") {
        const fee = result.fee === undefined ? "" : ` · fee ${result.fee.toLocaleString()} credits`;
        const verb = action.kind.startsWith("install") ? "Installed" : "Removed";
        pushAlert(`${verb} ${action.name ?? action.symbol}${fee}`, { severity: "info", timeoutMs: 5000 });
      }
      if (action.kind === "refine") {
        pushAlert(`${shipSymbol} refined ${result.produced ?? "nothing"}`, { severity: "info", timeoutMs: 5000 });
      }
      if (action.kind === "scanSystems" || action.kind === "scanWaypoints" || action.kind === "scanShips") {
        const found = result.found ?? [];
        const what = action.kind === "scanSystems" ? "system" : action.kind === "scanWaypoints" ? "waypoint" : "ship";
        pushAlert(`${shipSymbol} scan found ${String(found.length)} ${what}${found.length === 1 ? "" : "s"}: ${listed(found)}`, { severity: "info", timeoutMs: 8000 });
        // The answer is stored (meta#201): the known-systems list is a store read, never a game read.
        if (action.kind === "scanSystems") void queryClient.invalidateQueries({ queryKey: queryKeys.knownSystems() });
      }
      if (action.kind === "scanWaypoints" || action.kind === "chart") invalidateWaypointsOfChartedSystem(shipSymbol);
      if (action.kind === "chart") {
        const reward = result.chartReward === undefined ? "" : ` · reward ${result.chartReward.toLocaleString()} credits`;
        pushAlert(`${shipSymbol} charted ${result.chartedWaypoint ?? "the waypoint"}${reward}`, { severity: "info", timeoutMs: 8000 });
      }
      if (action.kind === "repair") {
        const cost = result.paid === undefined ? "" : ` · ${result.paid.toLocaleString()} credits`;
        pushAlert(`${shipSymbol} repaired${cost}`, { severity: "info", timeoutMs: 5000 });
      }
      if (action.kind === "scrap") {
        const value = result.paid === undefined ? "" : ` · paid ${result.paid.toLocaleString()} credits`;
        pushAlert(`${shipSymbol} scrapped${value}`, { severity: "info", timeoutMs: 8000 });
        // A ships poll in flight would put the ship back: stop it, then drop the ship. No ships read.
        await queryClient.cancelQueries({ queryKey: queryKeys.ships() });
        queryClient.setQueryData<Ship[]>(queryKeys.ships(), (prev) => prev?.filter((s) => s.symbol !== shipSymbol));
        navigate("fleet");
      }
      refreshAfter(action);
    },
    onError: (err, { action }) => {
      // A supply: whatever went wrong, hold and site are read again. A 5xx or no answer may have taken the goods, so
      // Supply also waits for a settled reconcile (`holdSupply`), and says so.
      if (action.kind === "supply") {
        refreshAfter(action);
        const unclear = !(err instanceof ApiError && err.status < 500);
        if (unclear) holdSupply(`${action.waypointSymbol} ${action.siteReadAt}`);
        const why = nonEmpty(err.message) ?? "Supply failed";
        pushAlert(unclear ? `${why}. No clear answer to the supply: the goods may be gone.` : why);
        return;
      }
      // A timed-out write may have landed: the kind's success refresh, once, never the success alerts.
      refreshIfTimedOut(err, () => { refreshAfter(action); });
      if (!(err instanceof WriteTimeoutError)) {
        // The orbit, or the flight mode, of a navigate may have landed before the navigate failed: re-read the ship.
        if (action.kind === "navigate" && (action.orbitFirst === true || action.flightMode !== undefined)) invalidateShip();
        // An outfitting call that failed may still have gone through (a timeout after the game charged): re-read what it changes. Never retried.
        if (OUTFITTING.has(action.kind)) invalidateOutfit();
      }
      pushAlert(nonEmpty(err.message) ?? FAILURE_TEXT[action.kind] ?? "Action failed");
    },
  });

  // Read from the mutation cache by key, not from this hook's own mutation: a screen that remounted while an action runs is still busy.
  const running = useMutationState({
    filters: { mutationKey: queryKeys.shipAction(symbol), status: "pending" },
    // Boundary: the cache holds the variables `mutate` was given, typed unknown.
    select: (m) => (m.state.variables as { action: ShipAction }).action.kind,
  });
  const pending = running[0] ?? null;
  // A ship in a running Fleet batch is busy too (meta#295): the batch would race a hand action.
  const inBatch = useShipInBatch(symbol);
  const blocked =
    symbol === null
      ? NO_SHIP_REASON
      : (gateReason(operator, SCOPE_FLEET_CONTROL) ??
        (locked ? ON_AUTOPILOT_REASON : pending !== null || inBatch ? BUSY_REASON : null));

  /** `onDone` runs only after the action succeeded (the Parts tool resets its pick there); `onTimedOut` only when the write timed out (it may have landed, and the hook has started its re-reads by then). */
  const act = (action: ShipAction, onDone?: () => void, onTimedOut?: () => void) => {
    // Click time, not render time: two clicks in one task both see the same `blocked`, and the mutation cache is where the first one is already pending.
    if (symbol === null || blocked !== null || queryClient.isMutating({ mutationKey: queryKeys.shipAction(symbol) }) > 0) return;
    mutation.mutate(
      { symbol, action },
      onDone || onTimedOut
        ? {
            ...(onDone ? { onSuccess: onDone } : {}),
            ...(onTimedOut ? { onError: (err: Error) => { if (err instanceof WriteTimeoutError) onTimedOut(); } } : {}),
          }
        : undefined,
    );
  };

  return { act, blocked, pending, surveys };
}

/** What `useShipActions` returns: one instance per screen, handed down to its parts so they share one `pending`. */
export type ShipActions = ReturnType<typeof useShipActions>;
