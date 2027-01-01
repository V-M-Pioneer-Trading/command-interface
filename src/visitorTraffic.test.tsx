import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { installMapSize, uninstallMapSize } from "./testing/mapSize";
import { installWorld, mountApp, type Seen } from "./testing/visitorWorld";

vi.mock("@clerk/clerk-react", () => ({
  useSignIn: () => ({ isLoaded: true, signIn: { firstFactorVerification: { status: "idle" } } }),
  useSignUp: () => ({ isLoaded: true, signUp: {}, setActive: () => undefined }),
  useUser: () => ({ user: null }),
}));

// What a signed-out visitor's page may ask for, whatever screen it is on and however long it stays open (meta#199): the
// stored copy, the money ledger, the automation reads, the navigation reads and every service's health probe. Anything else is a failure.
const AGENT = "/api/agent/v1/copy";
const AUTOMATION = "/api/automation/v1";
const NAVIGATION = "/api/navigation/v1";
const MARKET = "/api/market/v1";
const PUBLIC_READS: RegExp[] = [
  new RegExp(`^${MARKET}/systems/[^/]+/(markets|opportunities)$`),
  new RegExp(`^${MARKET}/waypoints/[^/]+/market$`),
  new RegExp(`^${MARKET}/systems/[^/]+/goods/[^/]+/history$`),
  new RegExp(`^${MARKET}/goods/[^/]+/supply-chain$`),
  new RegExp(`^${AGENT}(/agent|/ships|/contracts)?$`),
  new RegExp(`^${AUTOMATION}/autopilot/(status|ships|contracts|events|routines)$`),
  new RegExp(`^${AUTOMATION}/planner/(knobs|model|evaluation)$`),
  new RegExp(`^${AUTOMATION}/anomalies/digest$`),
  // The stored site of a waypoint under construction (meta#521), and a system's construction project (meta#590).
  new RegExp(`^${NAVIGATION}/waypoints/[^/]+/construction$`),
  new RegExp(`^${AUTOMATION}/construction/[^/]+$`),
  /^\/api\/agent\/v1\/rank$/,
  /^\/api\/agent\/v1\/earnings(\/ships|\/contracts|\/routes)?$/,
  new RegExp(`^${NAVIGATION}/systems$`),
  new RegExp(`^${NAVIGATION}/systems/[^/]+/waypoints$`),
  new RegExp(`^${NAVIGATION}/waypoints/[^/]+/shipyard$`),
  // Health probes of every service, st-gateway and ai-service included.
  /^\/api\/(agent|navigation|market|fleet|automation|auth|st-gateway)\/health$/,
  /^\/health$/,
];
// The routes of the old live agent reads, which reach the game on every call.
const OLD_LIVE_AGENT = /^\/api\/agent\/v1\/(agent|ships|contracts|current-agent)(\/|$)/;
const FLEET_API = "/api/fleet/v1/";

/** What a visitor presses to get to the state: tabs, the services menu, the Replan dialog and its Evaluate. */
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await act(() => vi.advanceTimersByTimeAsync(1_000));
};
const SCREENS: [string, string, (() => Promise<void>)?][] = [
  ["overview", "#/overview"],
  ["system", "#/system/X1-A"],
  ["system, a link that names a ship", "#/system/X1-A/ship/S-1"],
  ["galaxy", "#/system/X1-A", async () => { await press(/Back to galaxy/); }],
  ["overview Problems tab", "#/overview", async () => { await press(/^Problems/); }],
  ["overview Ships tab", "#/system/X1-A", async () => { await press("Ships"); }],
  ["fleet", "#/fleet"],
  ["fleet at a waypoint", "#/fleet/X1-A-A1"],
  ["fleet routes", "#/fleet/routes"],
  ["fleet routes, the old hash, since the reset", "#/routes", async () => { await press("Since reset"); }],
  ["autopilot status", "#/autopilot/status"],
  ["autopilot status, Why this", "#/autopilot/status", async () => { await press("Why this and not something else?"); }],
  ["autopilot knobs", "#/autopilot/knobs"],
  ["autopilot model", "#/autopilot/model"],
  ["autopilot log", "#/autopilot/log"],
  ["autopilot routines", "#/autopilot/routines"],
  ["contracts", "#/contracts"],
  ["contracts History", "#/contracts", async () => { await press("History"); }],
  ["ship", "#/ship/S-1"],
  ["ship in orbit", "#/ship/S-2"],
  ["ship Cargo tab", "#/ship/S-1", async () => { await press(/^Cargo/); }],
  // The pick starts the one read this tool causes itself: the other market (the yard's), stored only, no token.
  ["ship Cargo, good picked", "#/ship/S-1", async () => {
    await press(/^Cargo/);
    const row = screen.getByText("IRON_ORE").closest("button");
    if (row === null) throw new Error("the ore is not a row of the cargo list");
    fireEvent.click(row);
    await act(() => vi.advanceTimersByTimeAsync(1_000));
  }],
  ["ship in orbit Work tool (Refine)", "#/ship/S-2", async () => { await press(/^Work/); }],
  ["ship Parts tool", "#/ship/S-3", async () => { await press(/^Parts/); }],
  // Fly, Other systems, a pick (meta#399): the pick adds the one stored waypoint read of that system and nothing that spends.
  ["ship in orbit Fly, Other systems, a system picked", "#/ship/S-2", async () => {
    await press("Other systems");
    await press(/^X1-FAR, /);
  }],
  ["system, the Shipyard tab of a waypoint", "#/system/X1-A", async () => {
    await press(/^Waypoints/);
    await press(/C3/);
    fireEvent.click(screen.getByRole("button", { name: /^Shipyard/ }));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
  }],
  ["trading, a row picked", "#/trading", async () => { await press("Opportunities"); await press(/IRON_ORE/); }],
  ["trading prices, a good picked", "#/trading", async () => { await press("Prices"); await press(/IRON_ORE/); }],
  ["services menu", "#/overview", async () => { await press(/services/); }],
  [
    "Replan dialog, Evaluate",
    "#/fleet",
    async () => {
      fireEvent.click(screen.getByLabelText("Select all shown ships"));
      await press(/^Replan these/);
      await press("Evaluate");
    },
  ],
];
// Screens whose state is only reached by a press must show the request that press causes, so the list cannot go vacuous.
const MUST_ASK: Record<string, string> = {
  "Replan dialog, Evaluate": "/planner/evaluation",
  "autopilot status, Why this": "/planner/evaluation",
  "services menu": "/api/agent/v1/copy?",
  "contracts": "/autopilot/contracts",
  overview: "/api/agent/v1/earnings?",
  fleet: "/api/agent/v1/earnings/ships",
  "contracts History": "/api/agent/v1/earnings/contracts",
  "fleet routes": "/api/agent/v1/earnings/routes?window=6h",
  "fleet routes, the old hash, since the reset": "/api/agent/v1/earnings/routes?window=reset",
  "trading, a row picked": "/systems/X1-A/goods/IRON_ORE/history",
  "trading prices, a good picked": "/systems/X1-A/goods/IRON_ORE/history",
  "autopilot knobs": "/autopilot/events",
  "autopilot model": "/planner/model",
  "ship Cargo, good picked": "/api/market/v1/systems/X1-A/markets",
  "system, the Shipyard tab of a waypoint": "/waypoints/X1-A-C3/shipyard",
  "ship in orbit Fly, Other systems, a system picked": "/systems/X1-FAR/waypoints",
};
const TEN_MINUTES_MS = 10 * 60 * 1000;
const STEP_MS = 5_000;

let seen: Seen[];
// jsdom has no <dialog>.showModal (CLAUDE.md, traps): the replan dialog opens by setting `open`.
const dialog = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
const original = { showModal: dialog.showModal, close: dialog.close };
beforeEach(() => {
  dialog.showModal = function (this: HTMLDialogElement) { this.open = true; };
  dialog.close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); };
  vi.useFakeTimers();
  installMapSize();
  seen = installWorld();
});
afterEach(() => {
  dialog.showModal = original.showModal;
  dialog.close = original.close;
  cleanup();
  uninstallMapSize();
  vi.useRealTimers();
});

describe("a signed-out visitor's traffic (meta#199)", () => {
  it.each(SCREENS)("%s: ten minutes open send only public GET reads", async (name, hash, reach) => {
    window.location.hash = hash;
    mountApp();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    await reach?.();
    for (let t = 0; t < TEN_MINUTES_MS; t += STEP_MS) {
      await act(() => vi.advanceTimersByTimeAsync(STEP_MS));
    }

    expect(seen.length).toBeGreaterThan(0);
    const must = MUST_ASK[name];
    if (must !== undefined) expect(seen.some((r) => r.path.includes(must) || `${r.path}?`.includes(must))).toBe(true);
    expect(seen.filter((r) => r.method !== "GET")).toEqual([]);
    expect(seen.filter((r) => r.path.includes("forceRefresh"))).toEqual([]);
    expect(seen.filter((r) => r.authorization !== null)).toEqual([]);
    const paths = seen.map((r) => r.path.split("?")[0] ?? "");
    // Contracts asks for what each one made; Overview asks for neither the ships' nor the contracts' earnings (meta#477).
    if (name === "contracts") expect(paths).toContain("/api/agent/v1/earnings/contracts");
    if (name === "overview") expect(paths.filter((p) => p.startsWith("/api/agent/v1/earnings/"))).toEqual([]);
    expect(paths.filter((p) => OLD_LIVE_AGENT.test(p))).toEqual([]);
    expect(paths.filter((p) => p.startsWith(FLEET_API))).toEqual([]);
    expect(paths.filter((p) => !PUBLIC_READS.some((re) => re.test(p)))).toEqual([]);
  });

  it("a stored-only market miss reads Not stored yet on the Ship screen, signed out", async () => {
    seen = installWorld(undefined, { marketMiss: true });
    window.location.hash = "#/ship/S-1/cargo";
    mountApp();
    // The query cache tells the components on a faked 0 ms timer, so time has to pass after the answer too.
    for (let i = 0; i < 6; i++) await act(() => vi.advanceTimersByTimeAsync(1_000));

    expect(screen.getByText("Not stored yet")).toBeTruthy();
    expect(screen.queryByText("No goods for sale here")).toBeNull();
  });

  it("the Construction tab, a material picked: the public project read and what it is made from, nothing else", async () => {
    seen = installWorld(undefined, { building: true });
    window.location.hash = "#/system/X1-A";
    mountApp();
    for (let i = 0; i < 6; i++) await act(() => vi.advanceTimersByTimeAsync(1_000));
    await press(/^Construction · /);
    await press(/IRON_ORE/);
    for (let t = 0; t < TEN_MINUTES_MS; t += STEP_MS) await act(() => vi.advanceTimersByTimeAsync(STEP_MS));

    expect(seen.some((r) => r.path === `${AUTOMATION}/construction/X1-A`)).toBe(true);
    expect(seen.filter((r) => r.method !== "GET" || r.authorization !== null)).toEqual([]);
    expect(seen.map((r) => r.path.split("?")[0] ?? "").filter((p) => !PUBLIC_READS.some((re) => re.test(p)))).toEqual([]);
  });

  it("the list names every service's health probe", async () => {
    window.location.hash = "#/overview";
    mountApp();
    await act(() => vi.advanceTimersByTimeAsync(STEP_MS));
    const probes = new Set(seen.map((r) => r.path).filter((p) => p.endsWith("/health")));
    expect(probes.size).toBe(8);
  });
});
