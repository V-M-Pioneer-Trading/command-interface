import { useMemo } from "react";
import { queryOptions, useQueries, useQuery, type QueryKey, type UseQueryOptions } from "@tanstack/react-query";
import { agentService, type Ship } from "../api/agentService";
import { navigationService } from "../api/navigationService";
import { ApiError } from "../api/client";
import { retryOnce } from "../api/retry";
import { fleetService } from "../api/fleetService";
import { automationService } from "../api/automationService";
import { healthService } from "../api/healthService";
import { useOperator } from "../context/OperatorContext";
import { queryKeys } from "./queryKeys";
import { readSucceeded, startRead } from "./pressGuard";
import type { AnomaliesDigestParams, MetricsContextParams, ShipTask } from "../api/automationService";

const SYSTEM_HEALTH_POLL_MS = 10_000;
const SHIPS_POLL_MS = 12_000;
const AGENT_POLL_MS = 20_000;
const CONTRACTS_POLL_MS = 30_000;
const COOLDOWN_POLL_MS = 5_000;
const MARKET_POLL_MS = 30_000;
const AUTOPILOT_STATUS_POLL_MS = 5_000;
const SHIP_TASK_POLL_MS = 5_000;
const METRICS_CONTEXT_POLL_MS = 15_000;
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

/**
 * A read that agent-service or fleet-service will only answer for a signed-in
 * operator: no scope, just an authenticated caller (auth-design.md decision 3 —
 * these are reads about the one account the fleet plays, so not anonymous,
 * though they move nothing).
 *
 * Gated here rather than only server-side so a visitor doesn't fire a doomed
 * request on every poll interval. Every such query goes through this helper so
 * the rule lives in one place.
 */
interface GatedQueryOptions<TData, TSelected>
  extends Omit<UseQueryOptions<TData, Error, TSelected>, "queryKey" | "queryFn" | "enabled"> {
  key: () => QueryKey;
  /** `signal` aborts when TanStack cancels the read (a refetch with `cancelRefetch`): a result that arrives after that is not the query's data. */
  queryFn: (authToken: string | null, signal: AbortSignal) => Promise<TData>;
  enabled?: boolean;
}

function useGatedQuery<TData, TSelected = TData>({
  key,
  queryFn,
  enabled = true,
  ...options
}: GatedQueryOptions<TData, TSelected>) {
  const { isSignedIn, getToken } = useOperator();
  return useQuery({
    ...options,
    queryKey: key(),
    queryFn: async ({ signal }) => queryFn(await getToken(), signal),
    enabled: isSignedIn && enabled,
  });
}


// Unauthenticated and unconditional — the dashboard has no login wall, so
// this never gates on a session the way the queries below do.
export function useSystemHealthQuery() {
  return useQuery({
    queryKey: queryKeys.systemHealth(),
    queryFn: () => healthService.checkAll(),
    refetchInterval: SYSTEM_HEALTH_POLL_MS,
  });
}

export function useAgentQuery({ enabled = true }: { enabled?: boolean } = {}) {
  return useGatedQuery({
    key: queryKeys.agent,
    enabled,
    queryFn: (authToken) => agentService.getAgent(authToken),
    refetchInterval: AGENT_POLL_MS,
    retry: retryOnce,
  });
}

// The copy answers `[]` for an empty fleet, so QueryState reaches the panel's own empty state.
export function useShipsQuery() {
  return useGatedQuery({
    key: queryKeys.ships,
    queryFn: (authToken) => agentService.getShips(authToken),
    refetchInterval: SHIPS_POLL_MS,
    retry: retryOnce,
  });
}

export function useContractsQuery() {
  return useGatedQuery({
    key: queryKeys.contracts,
    queryFn: (authToken) => agentService.getContracts(authToken),
    refetchInterval: CONTRACTS_POLL_MS,
    retry: retryOnce,
  });
}

/**
 * What the autopilot decided about each contract (meta#193). The read needs `fleet:control`, so it is never sent
 * without it (`enabled`). It reaches no game, but it pulls the whole stored copy server-side, so it rides the contracts
 * read's cadence (`CONTRACTS_POLL_MS`, no timer of its own) and a failure is asked once, not on every mount, reconnect
 * or retry: `retryOnce` (none after a 503), `retryOnMount: false`, `refetchOnReconnect: false`, `gcTime: Infinity`
 * (a sign-out leaves the entry; the section draws from it only with `fleet:control`). `null` is the 404: no fleet scheduler, so no decisions.
 */
export function useContractDecisionsQuery({ enabled }: { enabled: boolean }) {
  return useGatedQuery({
    key: queryKeys.contractDecisions,
    queryFn: async (authToken, signal) => {
      // A read that answers with a list releases the presses that settled before it started (`pressGuard`), unless it was
      // cancelled meanwhile: the query drops a cancelled read's result, so it must not release anything either.
      const startedAt = startRead();
      const decisions = await automationService.getContractDecisions(authToken);
      if (decisions !== null && !signal.aborted) readSucceeded(startedAt);
      return decisions;
    },
    enabled,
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
  return useGatedQuery({
    key: queryKeys.copyStatus,
    queryFn: (authToken) => agentService.getCopyStatus(authToken),
    retry: false,
    refetchOnWindowFocus: false,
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
function systemWaypointsOptions(systemSymbol: string | null | undefined, getToken: () => Promise<string | null>) {
  return {
    queryKey: queryKeys.systemWaypoints(systemSymbol),
    queryFn: async () => navigationService.getSystemWaypoints(requireSymbol(systemSymbol), await getToken()),
    // `enabled` means the fn only runs with a symbol.
    enabled: !!systemSymbol,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    retryOnMount: false,
    refetchOnReconnect: false,
  } as const;
}

export function useSystemWaypointsQuery(systemSymbol: string | null | undefined) {
  const { getToken } = useOperator();
  return useQuery(systemWaypointsOptions(systemSymbol, getToken));
}

/**
 * The known-systems list (the galaxy level, meta#298): store only, it never reaches the game, takes no token and sends
 * no headers. Not polled for discovery: one read per minute of staleness at most, no refetch on focus, no retry.
 */
export function useKnownSystemsQuery() {
  return useQuery({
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
  const { getToken } = useOperator();
  return useQueries({
    queries: symbols.map((symbol) => systemWaypointsOptions(symbol, getToken)),
  });
}

export function useCooldownQuery(
  shipSymbol: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useGatedQuery({
    key: () => queryKeys.cooldown(shipSymbol),
    queryFn: (authToken) => fleetService.getCooldown(requireSymbol(shipSymbol), authToken),
    enabled: !!shipSymbol && enabled,
    refetchInterval: COOLDOWN_POLL_MS,
  });
}

export function useCargoQuery(shipSymbol: string | null | undefined) {
  return useGatedQuery({
    key: () => queryKeys.cargo(shipSymbol),
    queryFn: (authToken) => fleetService.getCargo(requireSymbol(shipSymbol), authToken),
    enabled: !!shipSymbol,
    select: (res) => res.data ?? null,
  });
}

export function useMarketQuery(
  waypointSymbol: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const { getToken } = useOperator();
  return useQuery({
    queryKey: queryKeys.market(waypointSymbol),
    queryFn: async () => navigationService.getMarket(requireSymbol(waypointSymbol), await getToken()),

    enabled: !!waypointSymbol && enabled,
    refetchInterval: MARKET_POLL_MS,
  });
}

/**
 * One yard's ship types, and for a yard one of our ships has been to, prices and fit. Public like the market read: a
 * visitor gets navigation-service's cache, a session adds a live fetch on a miss. Read once on page open, no poll (the
 * Shipyard section refetches it after a purchase). A 401 is the answer for a signed-out visitor on a cache miss, so it is
 * not retried; any other failure retries once, as the global default does. The guard that only a waypoint with the
 * SHIPYARD trait is read is the caller's mounting: `ShipyardSection` mounts `YardScreen` (the one caller) for such a
 * waypoint only.
 */
export function useShipyardQuery(waypointSymbol: string) {
  const { getToken } = useOperator();
  return useQuery({
    queryKey: queryKeys.shipyard(waypointSymbol),
    queryFn: async () => navigationService.getShipyard(waypointSymbol, await getToken()),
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

// `null` means metrics rollups aren't configured on this deployment (the
// route doesn't exist), not an error, like the task read's 404.
export function useMetricsContextQuery(params?: MetricsContextParams) {
  return useQuery({
    queryKey: queryKeys.metricsContext(params),
    queryFn: () => automationService.getMetricsContext(params),
    refetchInterval: METRICS_CONTEXT_POLL_MS,
  });
}

// `null` means anomaly detection isn't configured (no webhook set) — same
// "feature not enabled" treatment as useMetricsContextQuery.
export function useAnomaliesDigestQuery(params?: AnomaliesDigestParams) {
  return useQuery({
    queryKey: queryKeys.anomaliesDigest(params),
    queryFn: () => automationService.getAnomaliesDigest(params),
    refetchInterval: ANOMALIES_DIGEST_POLL_MS,
  });
}

// The whole event log, newest first. Public. Mounted by the Log tab only: 200 rows every 15 s is not paid on the other tabs.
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
  });
}

export function usePlannerModelQuery() {
  return useQuery({
    queryKey: queryKeys.plannerModel(),
    queryFn: () => automationService.getPlannerModel(),
    refetchInterval: PLANNER_MODEL_POLL_MS,
  });
}
