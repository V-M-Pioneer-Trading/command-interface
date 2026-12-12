import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { agentService } from "../api/agentService";
import { fleetService, type FlightMode, type ShipSurvey } from "../api/fleetService";
import { useAlerts } from "../context/AlertContext";
import { NO_CONTROL_SCOPE_REASON, SCOPE_FLEET_CONTROL, useOperator } from "../context/OperatorContext";
import { nonEmpty } from "../utils/nonEmpty";
import { handLocked, ON_AUTOPILOT_REASON } from "./handLock";
import { useAutopilotStatusQuery, useShipTaskQuery } from "./queries";
import { queryKeys } from "./queryKeys";

/** Everything the ship panels can do to one ship. Each kind is one service call (a `navigate` with `orbitFirst` is orbit, then navigate); the two that spend credits are `sell` and `buy`. */
export type ShipAction =
  | { kind: "orbit" }
  | { kind: "dock" }
  | { kind: "navigate"; waypointSymbol: string; orbitFirst?: boolean }
  | { kind: "refuel" }
  | { kind: "extract" }
  | { kind: "extractWithSurvey"; survey: ShipSurvey }
  | { kind: "survey" }
  | { kind: "flightMode"; flightMode: FlightMode }
  | { kind: "sell"; tradeSymbol: string; units: number }
  | { kind: "buy"; tradeSymbol: string; units: number }
  | { kind: "deliver"; contractId: string; tradeSymbol: string; units: number }
  | { kind: "transfer"; targetShipSymbol: string; tradeSymbol: string; units: number };

interface ActionResult {
  refuelUnits?: number | undefined;
  surveys?: ShipSurvey[] | undefined;
}

const FAILURE_TEXT: Partial<Record<ShipAction["kind"], string>> = {
  deliver: "Delivery failed",
  survey: "Survey failed",
};

/** What a `blocked` reason says when there is no ship, or nobody signed in. */
const NO_SHIP_REASON = "No ship selected";
const SIGNED_OUT_REASON = "Sign in to control ships";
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
  const { isSignedIn, can, getToken } = useOperator();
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

  const invalidateShip = (shipSymbol: string) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ships() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.cooldown(shipSymbol) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.cargo(shipSymbol) });
  };
  const invalidateAgent = () => void queryClient.invalidateQueries({ queryKey: queryKeys.agent() });

  const mutation = useMutation({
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
          // A failed orbit throws before navigate is sent.
          if (action.orbitFirst === true) await fleetService.orbit(shipSymbol, token);
          await fleetService.navigate(shipSymbol, action.waypointSymbol, token);
          return {};
        case "refuel": {
          const res = await fleetService.refuel(shipSymbol, token);
          return { refuelUnits: res.data?.transaction?.units };
        }
        case "extract":
          await fleetService.extract(shipSymbol, token);
          return {};
        case "extractWithSurvey":
          await fleetService.extractWithSurvey(shipSymbol, action.survey, token);
          return {};
        case "survey": {
          const res = await fleetService.survey(shipSymbol, token);
          return { surveys: res.data?.surveys ?? [] };
        }
        case "flightMode":
          await fleetService.setFlightMode(shipSymbol, action.flightMode, token);
          return {};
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
      }
    },
    onSuccess: (result, { symbol: shipSymbol, action }) => {
      if (action.kind === "refuel") {
        const units = result.refuelUnits;
        if (units === 0) {
          pushAlert("Tank already full (or ship has no fuel tank) — nothing to refuel", { severity: "info" });
        } else if (units !== undefined && units > 0) {
          pushAlert(`Refueled ${String(units)} units`, { severity: "info", timeoutMs: 3000 });
        }
      }
      if (action.kind === "survey") {
        queryClient.setQueryData<ShipSurvey[]>(queryKeys.surveys(shipSymbol), (prev) => [
          ...(prev ?? []),
          ...(result.surveys ?? []),
        ]);
      }
      invalidateShip(shipSymbol);
      if (action.kind === "refuel" || action.kind === "sell" || action.kind === "buy") invalidateAgent();
      if (action.kind === "deliver") void queryClient.invalidateQueries({ queryKey: queryKeys.contracts() });
    },
    onError: (err, { symbol: shipSymbol, action }) => {
      // The orbit of an orbit-first navigate may have landed before the navigate failed: re-read the ship.
      if (action.kind === "navigate" && action.orbitFirst === true) invalidateShip(shipSymbol);
      pushAlert(nonEmpty(err.message) ?? FAILURE_TEXT[action.kind] ?? "Action failed");
    },
  });

  const pending = mutation.isPending ? mutation.variables.action.kind : null;
  const blocked =
    symbol === null
      ? NO_SHIP_REASON
      : !isSignedIn
        ? SIGNED_OUT_REASON
        : !can(SCOPE_FLEET_CONTROL)
          ? NO_CONTROL_SCOPE_REASON
          : locked
            ? ON_AUTOPILOT_REASON
            : pending !== null
              ? BUSY_REASON
              : null;

  const act = (action: ShipAction) => {
    if (symbol === null || blocked !== null) return;
    mutation.mutate({ symbol, action });
  };

  return { act, blocked, pending, surveys };
}

/** What `useShipActions` returns: one instance per screen, handed down to its parts so they share one `pending`. */
export type ShipActions = ReturnType<typeof useShipActions>;
