import { ROUTINES } from "./routines";
import { vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../context/AlertProvider";
import { ANONYMOUS_OPERATOR, OperatorContext, type Operator } from "../context/OperatorContext";
import { contractEarnings, contractMoney, fleetEarnings, routeEarnings, routeRow, shipEarnings } from "./earnings";
import { Frame } from "../components/layout/Frame";

/**
 * A fake backend for the whole app, at the `fetch` boundary: every public read of every service answers a small, complete
 * world (two ships and a yard at one system, a running and an offered contract with a decision row, an armed autopilot),
 * and anything else answers 500. Every request is logged, so a test can say what a screen asked for and what it did not.
 * Used by the visitor-traffic test and the controls test (meta#199). Clerk is not here: the test mocks `@clerk/clerk-react`.
 */

export const SYSTEM = "X1-A";
export const MARKET_WP = "X1-A-A1";
export const OTHER_WP = "X1-A-B2";
export const YARD_WP = "X1-A-C3";

/** The operator a signed-out visitor is: Clerk loaded, nobody logged in, no token. */
export const VISITOR: Operator = { ...ANONYMOUS_OPERATOR };

const part = (symbol: string) => ({ symbol, name: `${symbol} name`, description: `${symbol} description` });
const moduleOf = (symbol: string, slots: number) => ({
  ...part(symbol),
  capacity: 0,
  range: 0,
  requirements: { power: 0, crew: 0, slots },
});

const ship = (
  symbol: string,
  status: "DOCKED" | "IN_ORBIT",
  waypoint: string,
  inventory = [{ symbol: "IRON_ORE", name: "Iron ore", description: "ore", units: 5 }],
  /** The waypoint type the ship's route ends at: a JUMP_GATE draws Jump…. */
  type = "PLANET",
  extraModules: ReturnType<typeof moduleOf>[] = [],
  extraMounts: ReturnType<typeof part>[] = [],
) => ({
  symbol,
  registration: { name: symbol, role: "EXCAVATOR", factionSymbol: "COSMIC" },
  nav: {
    systemSymbol: SYSTEM,
    waypointSymbol: waypoint,
    status,
    flightMode: "CRUISE",
    route: {
      origin: { symbol: waypoint, type: "PLANET", systemSymbol: SYSTEM, x: 0, y: 0 },
      destination: { symbol: waypoint, type, systemSymbol: SYSTEM, x: 0, y: 0 },
      departureTime: "2099-01-01T00:00:00.000Z",
      arrival: "2099-01-01T01:00:00.000Z",
    },
  },
  frame: { symbol: "FRAME_FRIGATE", name: "Frigate", moduleSlots: 4, mountingPoints: 2 },
  reactor: part("REACTOR"),
  engine: part("ENGINE"),
  modules: [moduleOf("CARGO", 2), moduleOf("CREW", 1), ...extraModules],
  mounts: [part("MOUNT_LASER"), ...extraMounts],
  fuel: { current: 50, capacity: 100 },
  cargo: { units: inventory.reduce((n, i) => n + i.units, 0), capacity: 40, inventory },
  cooldown: { shipSymbol: symbol, totalSeconds: 0, remainingSeconds: 0, expiration: "" },
});

/**
 * S-1 docked at the market with ore (sell, deliver, transfer to S-4, refuel); S-2 in orbit at the yard's asteroid (survey,
 * extract); S-3 docked at the yard with a mount and a module in its hold (install); S-4 docked beside S-1.
 */
export const SHIPS = [
  ship("S-1", "DOCKED", MARKET_WP),
  // S-2 is at a gate and has a warp drive: Jump… and Warp… are drawn (disabled for a visitor).
  // It also carries a gas siphon, a sensor array, a gas processor and a refinery (meta#344): Siphon, the three scans and Refine are drawn.
  ship(
    "S-2",
    "IN_ORBIT",
    YARD_WP,
    undefined,
    "JUMP_GATE",
    [moduleOf("MODULE_WARP_DRIVE_I", 1), moduleOf("MODULE_GAS_PROCESSOR_I", 1), moduleOf("MODULE_ORE_REFINERY_I", 1)],
    [part("MOUNT_GAS_SIPHON_I"), part("MOUNT_SENSOR_ARRAY_I")],
  ),
  ship("S-3", "DOCKED", YARD_WP, [
    { symbol: "MOUNT_GAS_SIPHON_I", name: "Gas siphon", description: "mount", units: 1 },
    { symbol: "MODULE_CARGO_HOLD_I", name: "Cargo hold", description: "module", units: 1 },
  ]),
  ship("S-4", "DOCKED", MARKET_WP, []),
];

const contract = (id: string, accepted: boolean, delivered: number) => ({
  id,
  factionSymbol: "COSMIC",
  type: "PROCUREMENT",
  accepted,
  fulfilled: false,
  expiration: "2099-01-02T00:00:00Z",
  deadlineToAccept: "2099-01-01T00:00:00Z",
  terms: {
    deadline: "2099-01-03T00:00:00Z",
    payment: { onAccepted: 100, onFulfilled: 900 },
    deliver: [{ tradeSymbol: "IRON_ORE", destinationSymbol: MARKET_WP, unitsRequired: 10, unitsFulfilled: delivered }],
  },
});

/** One running contract (Fulfill, Deliver), one offered with no decision row (Accept), one offered and passed over (Accept anyway). */
export const CONTRACTS = [contract("RUN00001-contract", true, 10), contract("OFF00001-contract", false, 0), contract("OFF00002-contract", false, 0)];

/** The decision rows: a passed-over offer (OFF00002); with `acceptedRow`, also the press that landed for OFF00001 (its list is refreshing). */
const decisions = (acceptedRow: boolean) => [
  ...(acceptedRow ? [{ ...DECLINED, contractId: "OFF00001-contract", status: "accepted", operatorAccepted: true }] : []),
  DECLINED,
];
const DECLINED = {
    contractId: "OFF00002-contract",
    status: "declined",
    tradeSymbol: "IRON_ORE",
    destinationWaypoint: OTHER_WP,
    units: 10,
    payment: 1000,
    expectedCost: 1200,
    expectedProfit: -200,
    reason: "below-threshold",
    acceptBy: "2099-01-01T00:00:00Z",
    acceptable: true,
    notAcceptableReason: null,
    operatorAccepted: false,
    waiting: null,
};

const waypoint = (symbol: string, type: string, x: number, y: number, traits: string[]) => ({
  symbol,
  type,
  systemSymbol: SYSTEM,
  x,
  y,
  orbitals: [],
  traits: traits.map((t) => ({ symbol: t, name: t, description: t })),
  isUnderConstruction: false,
});
const WAYPOINTS = [
  waypoint(MARKET_WP, "PLANET", 0, 0, ["MARKETPLACE"]),
  waypoint(OTHER_WP, "MOON", 3, 4, []),
  waypoint(YARD_WP, "ASTEROID", 10, 10, ["MARKETPLACE", "SHIPYARD"]),
];

const MARKET = { symbol: MARKET_WP, tradeGoods: [{ symbol: "IRON_ORE", type: "EXCHANGE", tradeVolume: 50, supply: "MODERATE", purchasePrice: 10, sellPrice: 5 }] };
const YARD = {
  symbol: YARD_WP,
  shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }],
  ships: [{ type: "SHIP_MINING_DRONE", name: "Mining drone", description: "d", purchasePrice: 3000, supply: "MODERATE", frame: part("FRAME_DRONE"), reactor: part("REACTOR"), engine: part("ENGINE"), modules: [], mounts: [] }],
};

const KNOBS = [
  { name: "credit.reserveFloor", class: "policy", value: 1000, default: 1000, min: 0, max: 1e6, description: "d" },
  { name: "contract.minProfitThreshold", class: "policy", value: 5000, default: 5000, min: 0, max: 1e6, description: "d" },
  { name: "contract.taskWeight", class: "policy", value: 1, default: 1, min: 0, max: 10, description: "d" },
  { name: "travel.speedUnitsPerHourPrior", class: "model", value: 30, default: 30, min: 0, max: 1e3, description: "d" },
];

/** One change of the reserve floor, so Knobs draws a Revert for it: the old value is allowed and not the one in use. */
const KNOB_EVENT = {
  id: "knob-1",
  type: "knob_changed",
  occurredAt: "2026-12-10T10:00:00Z",
  detail: { name: "credit.reserveFloor", previousValue: 500, newValue: 1000, actor: "user_other" },
};

const MODEL = {
  creditsPerCycleByWaypoint: {},
  fleetCreditsPerCycle: 5000,
  speedUnitsPerHour: 30,
  overheadHours: 0.3,
  fuelCreditsPerUnitDistance: 5,
  provenance: {
    waypointsWithOwnAverage: [],
    refuelSampleCount: 0,
    flightSampleCount: 0,
    miningSampleCount: 0,
    fuel: "prior",
    overhead: "prior",
    speed: "prior",
    creditsPerCycle: "prior",
  },
};

const EVALUATION = {
  shipSymbol: "S-1",
  status: "evaluated",
  stamp: "1",
  proposal: { kind: "mining", target: MARKET_WP },
  unable: [],
  current: { kind: "mining", target: MARKET_WP, creditsPerHour: 120 },
  options: [{ kind: "mining", target: MARKET_WP, creditsPerHour: 120 }],
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** The answer for a GET, by the path with its origin dropped; `undefined` is a path the world does not serve. */
/** One problem in the digest, open or acknowledged. */
const anomaly = (problem: "open" | "acknowledged") => ({
  id: "1",
  type: "error_rate",
  dedupeKey: "errors",
  detectedAt: "2026-12-10T10:00:00Z",
  detail: {},
  deliveredAt: null,
  deliveryAttempts: 0,
  acknowledgement: problem === "open" ? null : { actor: "user_1", at: "2026-12-10T10:05:00Z" },
});

function answer(path: string, autopilot: Autopilot, options: WorldOptions): Response | undefined {
  const agent = "/api/agent/v1";
  const automation = "/api/automation/v1";
  const navigation = "/api/navigation/v1";
  if (path === `${agent}/copy/agent`) return json({ symbol: "AGENT", headquarters: MARKET_WP, credits: 5000, startingFaction: "COSMIC", shipCount: 2 });
  if (path === `${agent}/copy/ships`) return json(SHIPS);
  if (path === `${agent}/copy/contracts`) return json(options.askable === true ? [] : CONTRACTS);
  if (path === `${agent}/copy`) return json({ lastReconciledAt: "2026-12-14T10:00:00Z", reconciling: false, startedAt: "2026-12-14T09:00:00Z" });

  // The money ledger: a counted hour, one ship with money, one contract with spending.
  if (path === `${agent}/rank`)
    return json({ ranking: { rank: 37, agents: 127, top: [{ symbol: "FIRST", credits: 9000 }], computedAt: "2026-12-14T10:00:00Z" }, nextResetAt: "2099-01-01T00:00:00Z" });
  if (path === `${agent}/earnings`) return json(fleetEarnings([[true, 1200], [false, 0]]));
  if (path === `${agent}/earnings/ships`) return json(shipEarnings(true, { "S-1": 800 }));
  if (path === `${agent}/earnings/routes`) return json(routeEarnings([routeRow({ kind: "mining", from: YARD_WP, to: MARKET_WP }, 800)]));
  if (path === `${agent}/earnings/contracts`) return json(contractEarnings(contractMoney(CONTRACTS[0]?.id ?? "", -100, null)));

  // The construction project of a system (meta#590): one where the market waypoint is under construction.
  if (path === `${automation}/construction/${SYSTEM}`)
    return json({ systemSymbol: SYSTEM, systemStored: true, ships: 2, project: options.building === true ? PROJECT : null });
  if (path === `${automation}/autopilot/status`) return json(autopilot);
  if (path === `${automation}/autopilot/routines`) return json({ routines: ROUTINES });
  if (path === `${automation}/autopilot/ships`)
    return json({
      tasks: SHIPS.map((s) => ({
        shipSymbol: s.symbol,
        taskKind: "mining",
        phase: "EXTRACT",
        asteroidWaypoint: YARD_WP,
        contractId: null,
        // S-4 is hand-controlled (Back to autopilot), S-2 is pinned (Release).
        manual: s.symbol === "S-4",
        pinnedKind: s.symbol === "S-2" ? "mining" : null,
        unable: s.symbol === "S-2" ? [{ kind: "mining", reason: "cannot mine: no mining mount" }] : [],
      })),
    });
  if (path === `${automation}/autopilot/contracts`) return json(options.askable === true ? { contracts: [], nextContract: ASKABLE } : { contracts: decisions(options.acceptedRow === true) });
  if (path === `${automation}/autopilot/events`) return json({ events: [KNOB_EVENT] });
  if (path === `${automation}/planner/knobs`) return json({ knobs: KNOBS });
  if (path === `${automation}/planner/model`) return json({ model: MODEL });
  if (path === `${automation}/planner/evaluation`) return json({ evaluations: [EVALUATION] });
  if (path === `${automation}/anomalies/digest`)
    return options.problem ? json({ anomalies: [anomaly(options.problem)], events: [] }) : json({ error: "not configured" }, 404);

  const marketWaypoints = "/api/market/v1/waypoints";
  const market = "/api/market/v1/systems";
  const stored = (symbol: string, type: string) => ({ symbol, readAt: "2026-12-14T10:00:00Z", imports: [], exports: [], exchange: [], tradeGoods: [{ symbol: "IRON_ORE", type, tradeVolume: 50, purchasePrice: 10, sellPrice: 15 }] });
  if (path === "/api/market/v1/goods/IRON_ORE/supply-chain")
    return json({ goodSymbol: "IRON_ORE", known: true, truncated: false, marketsStored: 2, goods: [{ symbol: "IRON_ORE", madeFrom: [] }], usedFor: [] });
  if (path === `${market}/${SYSTEM}/markets`) return json({ systemSymbol: SYSTEM, markets: [stored(MARKET_WP, "EXPORT"), stored(YARD_WP, "IMPORT")] });
  if (path === `${market}/${SYSTEM}/opportunities`)
    return json({ systemSymbol: SYSTEM, truncated: false, opportunities: [{ good: "IRON_ORE", buyWaypointSymbol: MARKET_WP, sellWaypointSymbol: YARD_WP, purchasePrice: 10, sellPrice: 15, difference: 5, buyTradeVolume: 50, sellTradeVolume: 50, distance: 14, buyReadAt: "2026-12-14T10:00:00Z", sellReadAt: "2026-12-14T10:00:00Z" }] });
  if (path === `${market}/${SYSTEM}/goods/IRON_ORE/history`)
    return json({ systemSymbol: SYSTEM, goodSymbol: "IRON_ORE", from: "2026-12-10T00:00:00Z", to: "2026-12-14T10:00:00Z", truncated: false, markets: [{ waypointSymbol: MARKET_WP, points: [{ at: "2026-12-12T10:00:00Z", purchasePrice: 10, sellPrice: 15 }] }] });

  if (path === `${navigation}/systems`) return json({ data: [{ symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: ["X1-FAR"], gate: `${YARD_WP}-G` }, { symbol: "X1-FAR", charted: true, x: 30, y: 40, type: "RED_STAR", connections: [], gate: "X1-FAR-I1" }] });
  if (path === `${navigation}/systems/${SYSTEM}/waypoints`) return json({ data: WAYPOINTS.map((w) => (options.building === true && w.symbol === MARKET_WP ? { ...w, isUnderConstruction: true } : w)) });
  if (path === `${navigation}/waypoints/${MARKET_WP}/construction`)
    return json({ symbol: MARKET_WP, site: { isComplete: false, readAt: "2026-12-14T10:00:00Z", materials: [{ tradeSymbol: "IRON_ORE", required: 10, fulfilled: 0 }] } });
  if (path === `${marketWaypoints}/${MARKET_WP}/market`) return options.marketMiss === true ? json({ error: "No cached data" }, 401) : json(MARKET);
  if (path === `${navigation}/waypoints/${YARD_WP}/shipyard`) return json(YARD);
  if (path.startsWith(`${navigation}/waypoints/`) && path.endsWith("/shipyard")) return new Response(null, { status: 401 });
  if (path.startsWith(`${marketWaypoints}/`) && path.endsWith("/market")) return new Response(null, { status: 401 });

  if (/^\/api\/(agent|navigation|fleet|automation|auth|st-gateway)\/health$/.test(path) || path === "/health") return json({ status: "ok" });
  return undefined;
}

const PROJECT = {
  waypoint: MARKET_WP,
  type: "JUMP_GATE",
  readAt: "2026-12-14T10:00:00Z",
  materials: [{ tradeSymbol: "IRON_ORE", required: 10, fulfilled: 0, remaining: 10, state: "sold", seller: { waypoint: MARKET_WP, price: 10, readAt: "2026-12-14T10:00:00Z", leastCost: 100 }, unreadMarkets: null, supplied: null }],
  leastCost: 100,
  notInCost: [],
};

/** One request the app made, as a test reads it. */
export interface Seen {
  method: string;
  /** Path and query, no origin. */
  path: string;
  authorization: string | null;
  headers: string[];
}

/** Variants of the world: `acceptedRow` adds the decision row of a press that landed (Accept stays closed, the list is refreshing). */
const ASKABLE = { state: "asking", reason: null, until: null, shipSymbol: "S-1", waypoint: "X1-A-B2", stamp: "1", pressable: true };

export interface WorldOptions {
  /** No contract, and the decisions read offers the press that asks for one (meta#512). */
  askable?: boolean;
  /** The digest lists one problem (without it the digest is not configured). */
  problem?: "open" | "acknowledged";
  acceptedRow?: boolean;
  /** market-service has no stored market (a visitor's 401): the Ship screen's Market tab says "Not stored yet". */
  marketMiss?: boolean;
  /** The market waypoint is under construction and its stored site needs IRON_ORE (meta#521): Supply and "Read again". */
  building?: boolean;
}

/** What the autopilot status read answers: the states that draw different menu entries (Arm…, Go live…, Pause, Resume, Abort). */
export interface Autopilot {
  status: "disarmed" | "armed" | "paused" | "aborted";
  mode: "shadow" | "live" | null;
}

/** Installs the fake backend as `fetch`; every request is pushed to the returned list. Undo with `vi.unstubAllGlobals()`. */
export function installWorld(autopilot: Autopilot = { status: "armed", mode: "shadow" }, options: WorldOptions = {}): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", (input: Request | string | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    seen.push({
      method: request.method,
      path: `${url.pathname}${url.search}`,
      authorization: request.headers.get("Authorization"),
      headers: [...request.headers.keys()],
    });
    const response = request.method === "GET" ? answer(url.pathname, autopilot, options) : undefined;
    return Promise.resolve(response ?? new Response(null, { status: 500, statusText: "the world does not serve this" }));
  });
  return seen;
}

/** The whole app (the frame, which draws every screen), as `main.tsx` mounts it, with the given operator and a fresh cache. */
export function mountApp(operator: Operator = VISITOR) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0, refetchOnWindowFocus: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={operator}>
          <Frame />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
