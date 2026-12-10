import { useMemo } from "react";
import { queryOptions, useQueries, useQuery, type QueryKey, type UseQueryOptions } from "@tanstack/react-query";
import { agentService, type Ship } from "../api/agentService";
import { navigationService } from "../api/navigationService";
import { ApiError } from "../api/client";
import { fleetService } from "../api/fleetService";
import { automationService } from "../api/automationService";
import { healthService } from "../api/healthService";
import { useOperator } from "../context/OperatorContext";
import { queryKeys } from "./queryKeys";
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
  queryFn: (authToken: string | null) => Promise<TData>;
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
    queryFn: async () => queryFn(await getToken()),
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

export function useAgentQuery() {
  return useGatedQuery({
    key: queryKeys.agent,
    queryFn: (authToken) => agentService.getAgent(authToken),
    refetchInterval: AGENT_POLL_MS,
  });
}

// A null answer means "no list" (agent-service, nil slice): an empty fleet, not
// an unconfigured feature. Normalised here so QueryState reaches the panel's own
// empty state instead of the blank `notConfigured` paragraph.
export function useShipsQuery() {
  return useGatedQuery({
    key: queryKeys.ships,
    queryFn: async (authToken) => (await agentService.getShips(authToken)) ?? [],
    refetchInterval: SHIPS_POLL_MS,
  });
}

export function useContractsQuery() {
  return useGatedQuery({
    key: queryKeys.contracts,
    queryFn: async (authToken) => (await agentService.getContracts(authToken)) ?? [],
    refetchInterval: CONTRACTS_POLL_MS,
  });
}

// Public — navigation-service serves its SQLite cache to anyone; a session,
// when there is one, only extends that to a live fetch-on-miss. So this fires
// for a visitor too, and the map draws before anyone signs in.
export function useSystemWaypointsQuery(systemSymbol: string | null | undefined) {
  const { getToken } = useOperator();
  return useQuery({
    queryKey: queryKeys.systemWaypoints(systemSymbol),
    queryFn: async () => navigationService.getSystemWaypoints(requireSymbol(systemSymbol), await getToken()),

    // `enabled` below means the fn only runs with a symbol.
    enabled: !!systemSymbol,
    staleTime: Infinity,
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
 * not retried; any other failure retries once, as the global default does. The caller passes `enabled` only for a
 * waypoint that carries the SHIPYARD trait.
 */
export function useShipyardQuery(
  waypointSymbol: string | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const { getToken } = useOperator();
  return useQuery({
    queryKey: queryKeys.shipyard(waypointSymbol),
    queryFn: async () => navigationService.getShipyard(requireSymbol(waypointSymbol), await getToken()),
    enabled: !!waypointSymbol && enabled,
    retry: (failureCount, error) => !(error instanceof ApiError && error.status === 401) && failureCount < 1,
  });
}

export function useAutopilotStatusQuery() {
  return useQuery({
    queryKey: queryKeys.autopilotStatus(),
    queryFn: () => automationService.getStatus(),
    refetchInterval: AUTOPILOT_STATUS_POLL_MS,
  });
}

// 404 ("no task for this ship yet") resolves to `null` rather than an error —
// a ship automation-service isn't managing is a normal state for this query,
// not a failure worth react-query's retry/error-boundary treatment. A real
// error here fans out per ship (Overview's badges, the Fleet section), so retries
// are capped at 1 (rather than react-query's default 3x backoff) to avoid a
// struggling automation-service getting hit by N ships' worth of stacked
// retries on top of the fixed 5s poll. One options object, so the Overview badge
// and the Fleet section share key, poll and retry.
export const shipTaskQueryOptions = (shipSymbol: string | null | undefined) =>
  queryOptions({
    queryKey: queryKeys.shipTask(shipSymbol),
    queryFn: () => automationService.getShipTask(requireSymbol(shipSymbol)),
    retry: 1,
    refetchInterval: SHIP_TASK_POLL_MS,
  });

export function useShipTaskQuery(shipSymbol: string | null | undefined) {
  return useQuery({ ...shipTaskQueryOptions(shipSymbol), enabled: !!shipSymbol });
}

/** One ship's task read: a task, `null` (404, no task) or `undefined` (not answered, or failed). */
export type TaskRead = ShipTask | null | undefined;

// Reads only `status` and `data`, so TanStack keeps the same array while nothing a reader sees changed. A read that
// is pending, or failed (even one that still holds old data from before the failure), is `undefined`: not answered.
const combineTaskReads = (results: { status: string; data: TaskRead }[]) =>
  results.map((r) => (r.status === "success" ? r.data : undefined));

/**
 * Every ship's task, keyed by ship symbol: a task, `null` (404, no task) or `undefined` (not answered, or failed).
 * Nothing runs until `ships` is answered, so a signed-out visitor fires nothing.
 *
 * shortcut: one GET per ship every 5 s against automation-service, so N ships cost N requests per 5 s; upgrade
 * when automation-service offers a bulk task read (none in src/generated/automation-service.ts today).
 */
export function useShipTaskReads(ships: readonly Ship[] | undefined): ReadonlyMap<string, TaskRead> {
  const reads = useQueries({
    queries: (ships ?? []).map((ship) => shipTaskQueryOptions(ship.symbol)),
    combine: combineTaskReads,
  });
  return useMemo(() => new Map((ships ?? []).map((ship, i) => [ship.symbol, reads[i]])), [ships, reads]);
}

// `null` means metrics rollups aren't configured on this deployment (the
// route doesn't exist), not an error — same treatment as useShipTaskQuery's 404.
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
