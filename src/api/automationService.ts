import { config } from "./config";
import { bearer, serviceClient, unwrap, unwrapOrNull, type AuthToken } from "./serviceClient";
import type { components, paths } from "../generated/automation-service";

// Types keep the spec's schema names. Call sites import them from here.
type Schemas = components["schemas"];
/** `T` with the fields of `R` in place of its own. `Omit` would lose every field: the schemas have an index signature. */
type With<T, R> = { [K in keyof T as K extends keyof R ? never : K]: T[K] } & R;
export type AutopilotSnapshot = Schemas["AutopilotSnapshot"];
export type AutopilotStatus = Schemas["AutopilotStatus"];
export type AutopilotMode = Schemas["AutopilotMode"];
export type ShipTask = With<Schemas["ShipTask"], { taskKind: TaskKind }>;
export type UnableKind = Schemas["UnableKind"];
export type Knob = Schemas["Knob"];
export type KnobClass = Schemas["KnobClass"];
export type EventLogEntry = Schemas["EventLogEntry"];

export type Anomaly = Schemas["Anomaly"];
export type CalibratedModel = Schemas["CalibratedModel"];
/**
 * `construction` and the fields named below (meta#590, automation-service#168) are written by hand until the spec
 * snapshot has them; a service without them sends none, so each is optional.
 */
export type TaskKind = Schemas["TaskKind"] | "construction" | "siphon";
/** Construction is set by the number of ships on a site, never by a pin; siphoning cannot be pinned yet. */
export type PinKind = Exclude<TaskKind, "construction" | "siphon">;
/** The confirm press: the work as the evaluation listed it, whether it was its proposal, and its stamp. */
export interface CyclePress {
  kind: TaskKind;
  target: string;
  proposal: boolean;
  stamp: string;
}
/** What one construction cycle brings; `market` is null with nothing to buy. */
export interface ConstructionOrder {
  tradeSymbol: string;
  market: string | null;
  units: number;
  estimatedCost: number;
}
export type Proposal = With<NonNullable<Schemas["ShipEvaluation"]["proposal"]>, { kind: TaskKind; construction?: ConstructionOrder }>;
export type ShipEvaluation = With<Schemas["ShipEvaluation"], { proposal?: Proposal | null }>;
export type EvaluationOption = Schemas["EvaluationOption"];
export type ContractDecision = Schemas["ContractDecision"];
export type NextContract = Schemas["NextContract"];
export type NotAcceptableReason = Schemas["NotAcceptableReason"];
export type WaitingReason = Schemas["WaitingReason"];
/** A ship of a site; between two cycles the last three are null. */
export interface ConstructionWorker {
  shipSymbol: string;
  phase: string | null;
  tradeSymbol: string | null;
  units: number | null;
}
export type ConstructionMaterial = Schemas["ConstructionMaterial"] & { blockedSince?: string | null };
export type ConstructionProject = With<
  Schemas["ConstructionProject"],
  /** `waitingFor`: why a place stays empty. */
  { materials: ConstructionMaterial[]; workers?: ConstructionWorker[]; waitingFor?: string | null }
>;
export type ConstructionAnswer = With<Schemas["ConstructionAnswer"], { project: ConstructionProject | null }>;

// The routines read (meta#628), written by hand from automation-service#169's openapi.json: the copy in openapi/ gets it
// with the refresh after that service is deployed, and these then become the generated schema names.
export interface RoutineActionStepData {
  name: string;
  action: string;
  place: string | null;
  then: string;
}
export interface RoutineDecisionStepData {
  name: string;
  cases: { condition: string | null; then: string }[];
}
export type RoutineStepData = RoutineActionStepData | RoutineDecisionStepData;
export interface Routine {
  kind: string;
  steps: RoutineStepData[];
}
interface RoutinePaths {
  "/api/automation/v1/autopilot/routines": {
    get: { responses: { 200: { content: { "application/json": { routines: Routine[] } } } } };
  };
}

// The spec types these query params as strings (they travel in a URL); callers
// pass numbers, and so do the query keys, so numbers are kept at this boundary.

export interface AnomaliesDigestParams {
  windowMinutes?: number;
  anomalyLimit?: number;
  eventLimit?: number;
}

/** Only the params that were supplied, as the strings the spec declares. */
function query<K extends string>(params: Partial<Record<K, number | undefined>>): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const key of Object.keys(params) as K[]) {
    const value = params[key];
    if (value !== undefined) out[key] = String(value);
  }
  return out;
}

const client = serviceClient<paths>(config.automationServiceUrl);
const routineClient = serviceClient<RoutinePaths>(config.automationServiceUrl);

// Reads are public: the observability surface — status, event log,
// knob values, per-ship task state — is meant to be watchable without
// credentials. Mutating calls carry a **Clerk** session token, not the
// SpaceTraders one: automation-service verifies it through auth-service and requires the
// `fleet:control` scope (autopilot arm/pause/abort), or `planner:advise` for
// `PUT /planner/knobs/:name`.
//
// The Clerk token is passed in per call rather than held here, because Clerk
// tokens are short-lived and refreshed by the SDK; caching one in this module
// would mean sending a stale token the moment it expires.
//
// An unauthenticated GET here sends **no headers
// at all**: no `bearer`, and serviceClient has no default headers (openapi-fetch
// adds Content-Type only when there is a body, and never Accept). That keeps it
// a CORS-simple request with no preflight, which is what the public read
// surface relies on — do not add a blanket custom header to this path without
// checking automation-service's allowed-headers list.
export const automationService = {
  getStatus: () => unwrap(client.GET("/api/automation/v1/autopilot/status")),
  // No credential in the body: st-gateway injects the game token on every
  // upstream call (auth-design.md decision 5), so arming is a statement of
  // intent and the Clerk session in the header is what proves you may make it.
  // No default mode: arming live starts unattended spending, so a caller that forgets the mode must not get it.
  arm: (mode: AutopilotMode, authToken: AuthToken) =>
    unwrap(client.POST("/api/automation/v1/autopilot/arm", { body: { mode }, ...bearer(authToken) })),
  pause: (authToken: AuthToken) => unwrap(client.POST("/api/automation/v1/autopilot/pause", bearer(authToken))),
  abort: (authToken: AuthToken) => unwrap(client.POST("/api/automation/v1/autopilot/abort", bearer(authToken))),
  // The task of every ship that has one, in one request. A ship missing from the list has no task. The route exists
  // only when the service has a fleet scheduler (mining configured); without one it 404s, the "no task for any ship"
  // state, not an error worth surfacing. The spec does not declare that 404. Each task carries `unable` (meta#355), read
  // from the stored ship copy on the server, never the game; the writes answer a task change without it.
  getShipTasks: async (): Promise<ShipTask[] | null> => {
    const body = await unwrapOrNull(client.GET("/api/automation/v1/autopilot/ships"), 404);
    return body ? body.tasks : null;
  },
  // The routines the service has loaded, step by step. Public. A 404 is a service without the read, `null`: every screen
  // then shows the phase words.
  getRoutines: async () => {
    const body = await unwrapOrNull(routineClient.GET("/api/automation/v1/autopilot/routines"), 404);
    return body ? body.routines : null;
  },
  // Per-ship manual control (meta#191). Operator only: `fleet:control` and a Clerk operator token. Take stops the
  // autopilot dispatching the ship; back hands it over again (idle until the next assignment). Both answer the ship's task.
  takeManualControl: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/automation/v1/autopilot/ships/{shipSymbol}/manual", {
        params: { path: { shipSymbol } },
        ...bearer(authToken),
      }),
    ),
  returnToAutopilot: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/automation/v1/autopilot/ships/{shipSymbol}/autopilot", {
        params: { path: { shipSymbol } },
        ...bearer(authToken),
      }),
    ),
  // Pin a ship to one kind of work, and release it (meta#192). Operator only: `fleet:control` and a Clerk operator
  // token. Both answer the ship's task change. Pin reads the stored ship copy (never the game); unpin reads nothing.
  pinShip: (shipSymbol: string, kind: PinKind, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/automation/v1/autopilot/ships/{shipSymbol}/pin", {
        params: { path: { shipSymbol } },
        body: { kind },
        ...bearer(authToken),
      }),
    ),
  unpinShip: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/automation/v1/autopilot/ships/{shipSymbol}/unpin", {
        params: { path: { shipSymbol } },
        ...bearer(authToken),
      }),
    ),
  // Confirms one cycle of one ship in armed Shadow (meta#484): the work and the `stamp` as the evaluation gave them.
  // Operator only. One press, one call; it sends nothing to the game itself. A 409's message is the refusal code.
  confirmCycle: (shipSymbol: string, body: CyclePress, authToken: AuthToken): Promise<With<Schemas["ShipTaskChangeAnswer"], { task: With<Schemas["ShipTaskChangeAnswer"]["task"], { taskKind: TaskKind }> }>> =>
    unwrap(
      client.POST("/api/automation/v1/autopilot/ships/{shipSymbol}/cycle", {
        params: { path: { shipSymbol } },
        // Boundary: the snapshot's kinds lack `construction` until its refresh.
        body: body as paths["/api/automation/v1/autopilot/ships/{shipSymbol}/cycle"]["post"]["requestBody"]["content"]["application/json"],
        ...bearer(authToken),
      }),
    ),
  // What each kind of work is worth to the named ships now (meta#192): a read that changes nothing, public like the
  // other automation reads (meta#199), so no headers. Read on a press, and once when a ship's card opens for an operator who may Assign: no retry, no polling. The
  // spec types `ships` as one string; the symbols are joined here.
  getEvaluation: async (shipSymbols: readonly string[]): Promise<ShipEvaluation[]> =>
    (
      await unwrap(
        client.GET("/api/automation/v1/planner/evaluation", { params: { query: { ships: shipSymbols.join(",") } } }),
      )
    ).evaluations,
  // What the autopilot decided about each declined offer and each accepted contract nobody works (meta#193): numbers
  // from our own store, no game call; `nextContract` says what the autopilot does about the next one (meta#511). Public (meta#199), so no headers. The route exists only with a fleet scheduler;
  // a 404 is "no decisions", `null`, not an error.
  getContractDecisions: async () => {
    const body = await unwrapOrNull(client.GET("/api/automation/v1/autopilot/contracts"), 404);
    return body;
  },
  // Accepts a declined offer by hand. Operator only (`fleet:control`). The server makes at most one game call per press
  // and none on a repeat; its 409/502 messages are codes (`expired`, `not-workable`, `contracts-off`, `refused`,
  // `outcome-pending`, `outcome-unknown`), which arrive as the `ApiError` message.
  acceptContractByHand: (contractId: string, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/automation/v1/autopilot/contracts/{contractId}/accept", {
        params: { path: { contractId } },
        ...bearer(authToken),
      }),
    ),
  // Asks the game for a new contract in armed Shadow (meta#511), with the ship and the `stamp` of `nextContract`.
  // Operator only. At most one game call; a stamp works once. A 409's message is the code, a 502 is `outcome-unknown` or a store.
  askForContract: (shipSymbol: string, stamp: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/automation/v1/autopilot/contracts/negotiate", { body: { shipSymbol, stamp }, ...bearer(authToken) })),
  // The route below only exists if the operator configured an anomaly webhook: otherwise
  // automation-service never registers it and a call 404s. That is a normal "feature not
  // enabled on this deployment" state here, not an error.
  getAnomaliesDigest: ({ windowMinutes, anomalyLimit, eventLimit }: AnomaliesDigestParams = {}) =>
    unwrapOrNull(
      client.GET("/api/automation/v1/anomalies/digest", {
        params: { query: query({ windowMinutes, anomalyLimit, eventLimit }) },
      }),
      404,
    ),
  // A system's construction project (meta#590), public and from stored data: never a game call. `project: null` is a
  // system without a site. A service without the route answers 404, `null` here: no tab.
  getConstructionProject: (systemSymbol: string) =>
    unwrapOrNull(client.GET("/api/automation/v1/construction/{systemSymbol}", { params: { path: { systemSymbol } } }), 404),
  // How many ships are set on the system's site, 0 to 5 (`fleet:control`). One call; the screen reads the number back.
  setConstructionShips: (systemSymbol: string, ships: number, authToken: AuthToken) =>
    unwrap(
      client.PUT("/api/automation/v1/construction/{systemSymbol}/ships", {
        params: { path: { systemSymbol } },
        body: { ships },
        ...bearer(authToken),
      }),
    ),
  // Marks a problem as seen, and takes that back (meta#513). Needs `fleet:control`; the answer is the mark, but the
  // screens read it from the digest.
  acknowledgeAnomaly: (dedupeKey: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/automation/v1/anomalies/acknowledge", { body: { dedupeKey }, ...bearer(authToken) })),
  unacknowledgeAnomaly: (dedupeKey: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/automation/v1/anomalies/unacknowledge", { body: { dedupeKey }, ...bearer(authToken) })),
  // What the planner believes and whether each belief was measured or assumed. A public read that is always
  // served (no scheduler gates it); the answer wraps the model as `{ model }`.
  getPlannerModel: async () => (await unwrap(client.GET("/api/automation/v1/planner/model"))).model,
  // The newest events, newest first: the whole log, not a slice. Public, no headers; the
  // spec types `limit` as a string, so the number is converted here like the other query params.
  getEvents: async (limit: number) =>
    (await unwrap(client.GET("/api/automation/v1/autopilot/events", { params: { query: query({ limit }) } }))).events,
  // Asks the fleet scheduler to replan now (the server only sets a flag; the work runs after
  // `replan.debounceSeconds`). The route exists only when the service has a fleet scheduler, so a 404 is a normal
  // "this deployment has none" answer, `null`. Needs `planner:advise`.
  replan: (authToken: AuthToken) =>
    unwrapOrNull(client.POST("/api/automation/v1/planner/replan", bearer(authToken)), 404),
  // Unlike anomalies, the knob API always exists — no operator config
  // gates it, so a call here never 404s for "feature not enabled."
  getKnobs: async () => (await unwrap(client.GET("/api/automation/v1/planner/knobs"))).knobs,
  setKnob: async (name: string, value: number, authToken: AuthToken) =>
    (
      await unwrap(
        client.PUT("/api/automation/v1/planner/knobs/{name}", {
          params: { path: { name } },
          body: { value },
          ...bearer(authToken),
        }),
      )
    ).knob,
};
