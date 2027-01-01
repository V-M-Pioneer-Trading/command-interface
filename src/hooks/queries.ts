import { useEffect, useMemo, useRef } from "react";
import { queryOptions, type QueryFunction, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { agentService, type RoutesWindow, type Ship } from "../api/agentService";
import { fleetService } from "../api/fleetService";
import { navigationService, type ConstructionSiteResponse } from "../api/navigationService";
import { ApiError } from "../api/client";
import { retryOnce } from "../api/retry";
import { automationService } from "../api/automationService";
import { marketService } from "../api/marketService";
import { healthService } from "../api/healthService";
import { useOperator, type Operator } from "../context/OperatorContext";
import { queryKeys } from "./queryKeys";
import { shipsByContract, type ShipsByContract } from "./contractShips";
import { readSucceeded, startRead } from "./pressGuard";
import type { AnomaliesDigestParams, ShipTask } from "../api/automationService";

const SYSTEM_HEALTH_POLL_MS = 10_000;
const SHIPS_POLL_MS = 12_000;
const AGENT_POLL_MS = 20_000;
const RANK_POLL_MS = 10 * 60_000;
const CONTRACTS_POLL_MS = 30_000;
const MARKET_POLL_MS = 30_000;
const CONSTRUCTION_POLL_MS = 60_000;
const AUTOPILOT_STATUS_POLL_MS = 5_000;
const SHIP_TASK_POLL_MS = 5_000;
const EARNINGS_POLL_MS = 15_000;
const SHIP_EARNINGS_POLL_MS = 30_000;
const CONTRACT_EARNINGS_POLL_MS = 30_000;
const ANOMALIES_DIGEST_POLL_MS = 15_000;
const KNOBS_POLL_MS = 15_000;
const PLANNER_MODEL_POLL_MS = 15_000;
const AUTOPILOT_EVENTS_POLL_MS = 15_000;
/** How many events the Log tab reads: the newest, no knob. The route has no cursor, so there is no "load older". */
export const EVENT_LOG_LIMIT = 200;

// Where a hook below passes its symbol argument to the API through
// `requireSymbol`: the hook also sets `enabled: !!symbol`, so the query function
// only ever runs with a real value. The argument is typed nullable because
// callers pass the selection, which starts out empty.
function requireSymbol(symbol: string | null | undefined): string {
  if (!symbol) throw new Error("query function ran without a symbol; `enabled` should have prevented it");
  return symbol;
}

// Unauthenticated and unconditional — the dashboard has no login wall (meta#199): every read below fires for a visitor
// too and sends no Authorization header, except the navigation reads, which add the session when there is one.
export function useSystemHealthQuery() {
  return useQuery({
    queryKey: queryKeys.systemHealth(),
    queryFn: () => healthService.checkAll(),
    refetchInterval: SYSTEM_HEALTH_POLL_MS,
  });
}

export function useAgentQuery({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.agent(),
    enabled,
    queryFn: () => agentService.getAgent(),
    refetchInterval: AGENT_POLL_MS,
    retry: retryOnce,
  });
}

// Rank and next reset (meta#526): read when the frame mounts and then every 10 minutes, nothing in between, so no retry
// and no refetch when the network returns.
export function useRankQuery() {
  return useQuery({
    queryKey: queryKeys.rank(),
    queryFn: () => agentService.getRank(),
    refetchInterval: RANK_POLL_MS,
    retry: false,
    refetchOnReconnect: false,
  });
}

// The copy answers `[]` for an empty fleet, so QueryState reaches the panel's own empty state.
export function useShipsQuery() {
  return useQuery({
    queryKey: queryKeys.ships(),
    queryFn: () => agentService.getShips(),
    refetchInterval: SHIPS_POLL_MS,
    retry: retryOnce,
  });
}

export function useContractsQuery({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    enabled,
    queryKey: queryKeys.contracts(),
    queryFn: async ({ signal }) => {
      // A read that started after a hand negotiate settled and answers releases its hold (`pressGuard`), unless cancelled.
      const startedAt = startRead();
      const contracts = await agentService.getContracts();
      if (!signal.aborted) readSucceeded(startedAt, true);
      return contracts;
    },
    refetchInterval: CONTRACTS_POLL_MS,
    retry: retryOnce,
  });
}

/**
 * What the autopilot decided about each contract (meta#193). Public (meta#199): it fires for a visitor, with no header.
 * It reaches no game, but it pulls the whole stored copy server-side, so it rides the contracts
 * read's cadence (`CONTRACTS_POLL_MS`, no timer of its own) and a failure is asked once, not on every mount, reconnect
 * or retry: `retryOnce` (none after a 503), `retryOnMount: false`, `refetchOnReconnect: false`, `gcTime: Infinity`. `null` is the 404: no fleet scheduler, so no decisions.
 */
export function useContractDecisionsQuery() {
  return useQuery({
    queryKey: queryKeys.contractDecisions(),
    queryFn: async ({ signal }) => {
      // A read that answers with a list releases the presses that settled before it started (`pressGuard`), unless it was
      // cancelled meanwhile: the query drops a cancelled read's result, so it must not release anything either.
      const startedAt = startRead();
      const decisions = await automationService.getContractDecisions();
      if (decisions !== null && !signal.aborted) readSucceeded(startedAt);
      return decisions;
    },
    refetchInterval: CONTRACTS_POLL_MS,
    retry: retryOnce,
    retryOnMount: false,
    refetchOnReconnect: false,
    gcTime: Infinity,
  });
}

/**
 * When the stored copy was last reconciled with the game. Read from our own store when the services menu opens (the
 * only caller mounts while the menu is open) and again after a press of "Reconcile with the game": no poll, no retry,
 * no refetch on window focus. It never reaches the game.
 */
export function useCopyStatusQuery() {
  return useQuery({
    queryKey: queryKeys.copyStatus(),
    queryFn: () => agentService.getCopyStatus(),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * The purchase hold's release read (meta#238): the stored copy's status every 20 s, only while held. The key carries the
 * failure time, so a copy status cached before the hold is never used; `queryFn` holds the release logic (purchaseHold.ts).
 */
export function usePurchaseHoldCopyQuery(kind: "purchase" | "supply", heldAt: number | null, queryFn: QueryFunction) {
  return useQuery({
    queryKey: queryKeys.purchaseHoldCopyStatus(kind, heldAt),
    enabled: heldAt !== null,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: AGENT_POLL_MS,
    queryFn,
  });
}

// Public — navigation-service serves its SQLite cache to anyone; a session,
// when there is one, only extends that to a live fetch-on-miss. So this fires
// for a visitor too, and the map draws before anyone signs in.
//
// One options object for the shown system's read and for the galaxy level's reads of the systems the operator's ships
// are in, so both observers of one key agree. A system's first walk calls the game, so a failed one is asked once per
// page load: `retry: false` (no global retry), `retryOnMount: false` (no ask when a screen mounts again),
// `refetchOnReconnect: false` (none when the network returns) and `gcTime: Infinity` (the entry, a failure too, is
// never collected, as the surveys'); the next page load is the retry. Every consumer of this hook gets the same rule.
function systemWaypointsOptions(
  systemSymbol: string | null | undefined,
  { getToken, isLoaded }: Pick<Operator, "getToken" | "isLoaded">,
) {
  return {
    queryKey: queryKeys.systemWaypoints(systemSymbol),
    queryFn: async () => navigationService.getSystemWaypoints(requireSymbol(systemSymbol), await getToken()),
    // `enabled` means the fn only runs with a symbol. Not before Clerk has loaded: a read sent with no token would be
    // an operator's first read of a system too, a miss (401) that this options object never asks again.
    enabled: !!systemSymbol && isLoaded,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    retryOnMount: false,
    refetchOnReconnect: false,
  } as const;
}

/**
 * A navigation miss is cached for good (`retry: false`, `gcTime: Infinity`, `retryOnMount: false`) and the keys carry no
 * credential, so a visitor's 401 would stay for the operator who signs in without a reload (the new-account flow). When
 * the signed-in state changes, the three navigation reads are reset: the cache forgets them and the mounted ones ask
 * again, now with (or without) the token. Mounted once, by the frame.
 */
export function useResetNavigationReadsOnSignInChange() {
  const { isSignedIn } = useOperator();
  const queryClient = useQueryClient();
  const previous = useRef(isSignedIn);
  useEffect(() => {
    if (previous.current === isSignedIn) return;
    previous.current = isSignedIn;
    for (const queryKey of queryKeys.navigationReads()) void queryClient.resetQueries({ queryKey });
  }, [isSignedIn, queryClient]);
}

export function useSystemWaypointsQuery(systemSymbol: string | null | undefined) {
  const operator = useOperator();
  return useQuery(systemWaypointsOptions(systemSymbol, operator));
}

/**
 * The known-systems list (the galaxy level, meta#298): store only, it never reaches the game, takes no token and sends
 * no headers. Not polled for discovery: one read per minute of staleness at most, no refetch on focus, no retry.
 */
export function useKnownSystemsQuery(options: { enabled?: boolean } = {}) {
  return useQuery({
    ...options,
    queryKey: queryKeys.knownSystems(),
    queryFn: () => navigationService.getSystems(),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * One waypoint read per distinct system an operator's ship is in, on the same key as `useSystemWaypointsQuery` (so the
 * shown system's read is the same request): a ship is the only trigger, listed or not, charted or not, and the read is
 * what registers a newly reached system on the list. Never for a system with no ship of ours, and never from a click,
 * a row, a zoom or a pan: `symbols` is the ships' systems and nothing else. The options are `systemWaypointsOptions`' (a failed first walk is
 * asked once per page load). The answers come back in the order of `symbols`.
 */
export function useShipSystemWaypointReads(symbols: readonly string[]) {
  const operator = useOperator();
  return useQueries({
    queries: symbols.map((symbol) => systemWaypointsOptions(symbol, operator)),
  });
}

export function useMarketQuery(
  waypointSymbol: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const { getToken, isLoaded } = useOperator();
  return useQuery({
    queryKey: queryKeys.market(waypointSymbol),
    queryFn: async () => marketService.getMarket(requireSymbol(waypointSymbol), await getToken()),

    // Not before Clerk has loaded: the session is what lets an operator's miss fetch live.
    enabled: !!waypointSymbol && enabled && isLoaded,
    refetchInterval: MARKET_POLL_MS,
  });
}

/**
 * One yard's ship types, and for a yard one of our ships has been to, prices and fit. Public like the market read: a
 * visitor gets navigation-service's cache, a session adds a live fetch on a miss. Read once when the Shipyard tool of a picked place
 * mounts, no poll (the tool refetches it after a purchase; an invalidation beats `staleTime`). A 401 is the answer for a
 * signed-out visitor on a cache miss, so it is not retried; any other failure retries once, as the global default does, and a failed read stays failed
 * (`retryOnMount: false`) until the next sign-in change or page load, so a remount never re-asks the game. The guard
 * that only a waypoint with the SHIPYARD trait is read is the caller's mounting: `PlaceToolLayer` mounts `ShipyardTab`
 * (the one caller) for such a waypoint only, on the first open of the Shipyard row (never on a pick).
 */
export function useShipyardQuery(waypointSymbol: string) {
  const { getToken, isLoaded } = useOperator();
  return useQuery({
    queryKey: queryKeys.shipyard(waypointSymbol),
    queryFn: async () => navigationService.getShipyard(waypointSymbol, await getToken()),
    enabled: isLoaded,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retryOnMount: false,
    retry: (failureCount, error) => !(error instanceof ApiError && error.status === 401) && failureCount < 1,
  });
}

/**
 * One yard's `modificationsFee`, from navigation-service's store only: the read carries no token, so a cache miss answers
 * 401 instead of fetching from SpaceTraders (core rule: the game is called only when required). Any failure means the
 * fee is unknown. No retry, no poll; `enabled` is the caller's (ship not in transit, waypoint known to have a SHIPYARD).
 */
export function useStoredShipyardQuery(waypointSymbol: string, { enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: queryKeys.storedShipyard(waypointSymbol),
    queryFn: () => navigationService.getShipyard(waypointSymbol),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
}

/**
 * The markets of the Cargo tool's "elsewhere" line, each from market-service's store only: the read carries no
 * token and no `forceRefresh`, so a miss answers 401 and can never reach the game. Any failure means "not stored". No
 * retry, no poll, no refetch on focus; `enabled` is the caller's (a good is picked), so nothing is read on open.
 */
export function useStoredMarketsQuery(waypointSymbols: readonly string[], { enabled }: { enabled: boolean }) {
  return useQueries({
    queries: waypointSymbols.map((waypointSymbol) => ({
      queryKey: queryKeys.storedMarket(waypointSymbol),
      queryFn: () => marketService.getMarket(waypointSymbol),
      enabled,
      retry: false,
      retryOnMount: false,
      refetchOnWindowFocus: false,
      staleTime: 60_000,
    })),
  });
}

/**
 * The stored construction sites of `waypointSymbols` (the waypoints under construction that a screen shows): one GET
 * each, never a game call, no token. Read on mount and every `CONSTRUCTION_POLL_MS`, so a site someone else finishes
 * loses its mark by itself; a finished site is not read again.
 */
export function useStoredConstructionQueries(waypointSymbols: readonly string[]) {
  return useQueries({
    queries: waypointSymbols.map((waypointSymbol) => ({
      queryKey: queryKeys.construction(waypointSymbol),
      queryFn: () => navigationService.getConstructionSite(waypointSymbol),
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: CONSTRUCTION_POLL_MS,
      refetchInterval: (query: { state: { data?: ConstructionSiteResponse | undefined } }) =>
        query.state.data?.site?.isComplete === true ? (false as const) : CONSTRUCTION_POLL_MS,
    })),
  });
}

/**
 * One system's waypoints from navigation-service's store only (the Warp dialog's second step): the read carries no token,
 * so a miss answers 401 and can never reach the game. Any failure means "not stored". No retry, no poll.
 */
export function useStoredSystemWaypointsQuery(systemSymbol: string | null) {
  return useQuery({
    queryKey: queryKeys.storedSystemWaypoints(systemSymbol),
    queryFn: () => navigationService.getSystemWaypoints(requireSymbol(systemSymbol)),
    enabled: systemSymbol !== null,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
}

/**
 * The routines (meta#629), asked once per page load however many cards show one: never stale, never dropped, not
 * retried, not asked again after a failure, so a screen then keeps the phase words until a reload.
 */
export function useRoutinesQuery() {
  return useQuery({
    queryKey: queryKeys.routines(),
    queryFn: () => automationService.getRoutines(),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useAutopilotStatusQuery() {
  return useQuery({
    queryKey: queryKeys.autopilotStatus(),
    queryFn: () => automationService.getStatus(),
    refetchInterval: AUTOPILOT_STATUS_POLL_MS,
  });
}

// Every ship's task in one request per poll, however many screens show them: Fleet, Overview, the System section, the
// Autopilot plan and the Ship screen read this one entry. `null` is the 404 (automation-service has no fleet scheduler, so no ship has a
// task), not an error; a ship missing from the list has no task either. Retries are capped at 1 (rather than
// react-query's default 3x backoff) so a struggling automation-service is not hit by stacked retries on top of the
// fixed 5s poll.
const shipTasksQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.shipTasks(),
    queryFn: () => automationService.getShipTasks(),
    retry: 1,
    refetchInterval: SHIP_TASK_POLL_MS,
  });

/** Every ship's task, read once when the screen opens and not polled; `undefined` while unanswered or failed. */
export function useShipTasksOnce(): readonly ShipTask[] | undefined {
  const { status, data } = useQuery({ ...shipTasksQueryOptions(), refetchInterval: false });
  return useMemo(() => (status === "success" ? (data ?? []) : undefined), [status, data]);
}

/**
 * market-service's stored reads (meta#489): public, never a game call, asked once when the screen opens and not polled.
 * No retry and no refetch on reconnect; opening the screen again after a minute asks again.
 */
const storedMarketReads = { retry: false, staleTime: 60_000, refetchOnReconnect: false, refetchOnWindowFocus: false } as const;

export function useSystemMarketsQuery(systemSymbol: string, { kept = false }: { kept?: boolean } = {}) {
  // `kept` (a picked good's card, meta#486): once read, another good or place asks nothing; its ages say how old it is.
  return useQuery({ ...storedMarketReads, ...(kept ? { staleTime: Infinity } : {}), queryKey: queryKeys.systemMarkets(systemSymbol), queryFn: () => marketService.getSystemMarkets(systemSymbol) });
}

export function useOpportunitiesQuery(systemSymbol: string) {
  return useQuery({ ...storedMarketReads, queryKey: queryKeys.opportunities(systemSymbol), queryFn: () => marketService.getOpportunities(systemSymbol) });
}

/** The price history of one good in a system, all its markets at once: read when a row is first picked. */
export function useGoodHistoryQuery(systemSymbol: string, goodSymbol: string) {
  return useQuery({
    ...storedMarketReads,
    staleTime: Infinity,
    queryKey: queryKeys.goodHistory(systemSymbol, goodSymbol),
    queryFn: () => marketService.getGoodHistory(systemSymbol, goodSymbol),
  });
}

/** The supply chain of one good (meta#523): asked when its card or material is first opened, then kept. */
export function useSupplyChainQuery(systemSymbol: string, goodSymbol: string, enabled = true) {
  return useQuery({
    ...storedMarketReads,
    staleTime: Infinity,
    gcTime: Infinity,
    enabled,
    queryKey: queryKeys.supplyChain(systemSymbol, goodSymbol),
    queryFn: () => marketService.getSupplyChain(systemSymbol, goodSymbol),
  });
}

/** The shared all-ships read as a query: a screen that must tell a 404 (`null`, no fleet scheduler) from no answer. */
export function useShipTaskListQuery() {
  return useQuery(shipTasksQueryOptions());
}

/** One ship's task from the shared read: a task, `null` (no task) or, while the read is unanswered or failed, the query's own state. */
export function useShipTaskQuery(shipSymbol: string) {
  return useQuery({
    ...shipTasksQueryOptions(),
    select: (tasks) => tasks?.find((t) => t.shipSymbol === shipSymbol) ?? null,
  });
}

/** One ship's task read: a task, `null` (404, no task) or `undefined` (not answered, or failed). */
export type TaskRead = ShipTask | null | undefined;

/**
 * Every ship's task, keyed by ship symbol: a task, `null` (no task: the ship is missing from the answer, or the route
 * answered 404) or `undefined` (not answered, or failed). Nothing runs until `ships` is answered, so a signed-out
 * visitor fires nothing. A read that is pending, or failed (even one that still holds old data from before the
 * failure), is `undefined` for every ship: not answered.
 */
export function useShipTaskReads(ships: readonly Ship[] | undefined): ReadonlyMap<string, TaskRead> {
  const { status, data } = useQuery({ ...shipTasksQueryOptions(), enabled: ships !== undefined });
  return useMemo(() => {
    const byShip = status === "success" && data ? new Map(data.map((t) => [t.shipSymbol, t])) : null;
    return new Map<string, TaskRead>(
      (ships ?? []).map((ship) => [ship.symbol, status === "success" ? (byShip?.get(ship.symbol) ?? null) : undefined]),
    );
  }, [ships, status, data]);
}

/**
 * The ships that fly each contract, read from the shared all-ships task entry (same key, same poll). Runs only while
 * `enabled` (the Contracts view Now with a running contract). `undefined`: not answered (pending, or failed, even
 * with old data); a 404 is answered: nobody.
 */
export function useContractShips(enabled: boolean): ShipsByContract {
  const { status, data } = useQuery({ ...shipTasksQueryOptions(), enabled });
  return useMemo(() => shipsByContract(data, status), [status, data]);
}

// agent-service's money ledger. A screen uses a value only while its read's `status` is success.
export function useFleetEarningsQuery() {
  return useQuery({ queryKey: queryKeys.earnings(), queryFn: () => agentService.getFleetEarnings(), refetchInterval: EARNINGS_POLL_MS });
}

export function useShipEarningsQuery() {
  return useQuery({ queryKey: queryKeys.shipEarnings(), queryFn: () => agentService.getShipEarnings(), refetchInterval: SHIP_EARNINGS_POLL_MS });
}

/** The routes read of one window. A 503 is "ask later": not retried, and the data of the last answer stays in the cache. */
export function useRouteEarningsQuery(window: RoutesWindow) {
  return useQuery({ queryKey: queryKeys.routeEarnings(window), queryFn: () => agentService.getRouteEarnings(window), retry: retryOnce, refetchInterval: EARNINGS_POLL_MS });
}

/** Every task of the shared all-ships read, without a ship list; `undefined` while not answered or failed. A 404 is no tasks. */
export function useAllShipTasks(): readonly ShipTask[] | undefined {
  const { status, data } = useQuery(shipTasksQueryOptions());
  return useMemo(() => (status === "success" ? (data ?? []) : undefined), [status, data]);
}

export function useContractEarningsQuery() {
  return useQuery({ queryKey: queryKeys.contractEarnings(), queryFn: () => agentService.getContractEarnings(), refetchInterval: CONTRACT_EARNINGS_POLL_MS });
}

// `null` means anomaly detection isn't configured (no webhook set): "feature not enabled", not an error.
export function useAnomaliesDigestQuery(params?: AnomaliesDigestParams) {
  return useQuery({
    queryKey: queryKeys.anomaliesDigest(params),
    queryFn: () => automationService.getAnomaliesDigest(params),
    refetchInterval: ANOMALIES_DIGEST_POLL_MS,
  });
}

// The whole event log, newest first. Public. Mounted by the Log and Knobs tabs only (Knobs lists a knob's changes from
// it): 200 rows every 15 s is not paid anywhere else.
export function useAutopilotEventsQuery() {
  return useQuery({
    queryKey: queryKeys.autopilotEvents(),
    queryFn: () => automationService.getEvents(EVENT_LOG_LIMIT),
    refetchInterval: AUTOPILOT_EVENTS_POLL_MS,
  });
}

export function useKnobsQuery() {
  return useQuery({
    queryKey: queryKeys.knobs(),
    queryFn: () => automationService.getKnobs(),
    refetchInterval: KNOBS_POLL_MS,
    // Kept for the session: the Fleet card colours a ship's condition by the knob without reading it (meta#528).
    gcTime: Infinity,
  });
}

export function usePlannerModelQuery() {
  return useQuery({
    queryKey: queryKeys.plannerModel(),
    queryFn: () => automationService.getPlannerModel(),
    refetchInterval: PLANNER_MODEL_POLL_MS,
  });
}

/**
 * The game's price for repairing or scrapping one ship, for the Confirm that is open (meta#344). A game read, so it
 * needs the session and `fleet:control`, and it is sent once per open: `staleTime` Infinity, `gcTime` 0 (a reopen is a
 * new read), no retry and no refetch on mount, focus or reconnect, no poll. `enabled` is the dialog being open and the
 * control not blocked; a signed-out visitor never reads it.
 */
export function useShipPriceQuery(kind: "repair" | "scrap", shipSymbol: string, enabled: boolean) {
  const { getToken } = useOperator();
  return useQuery({
    queryKey: queryKeys.shipPrice(kind, shipSymbol),
    queryFn: async () => {
      const token = await getToken();
      const res = kind === "repair" ? await fleetService.repairPrice(shipSymbol, token) : await fleetService.scrapPrice(shipSymbol, token);
      return res.data?.transaction?.totalPrice ?? null;
    },
    enabled,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    retryOnMount: false,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
