import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import { queryKeys } from "../../hooks/queryKeys";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Agent, type Ship } from "../../api/agentService";
import { fleetService } from "../../api/fleetService";
import { automationService, type Anomaly, type ShipTask } from "../../api/automationService";
import { navigationService, type SystemWaypointsResponse } from "../../api/navigationService";
import { installMapSize, resizeMap, uninstallMapSize } from "../../testing/mapSize";
import { useRoute } from "../../routing/route";
import { SectionCell } from "../layout/SectionCell";
import { AutopilotButton } from "../autopilot/AutopilotButton";
import { StatusTab } from "../autopilot/StatusTab";
import { OverviewSection } from "./OverviewSection";
import { resetPanelHidden } from "./panelHidden";

const signedIn: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
};
const signedOut: Operator = { ...signedIn, isSignedIn: false, getToken: () => Promise.resolve(null), can: () => false };

const waypoints = {
  data: [
    { symbol: "X1-A-A1", type: "PLANET", x: 0, y: 0, traits: [] },
    { symbol: "X1-A-B2", type: "MOON", x: 0, y: 0, orbits: "X1-A-A1", traits: [] },
    { symbol: "X1-A-C3", type: "GAS_GIANT", x: 120, y: 80, traits: [] },
  ],
} as unknown as SystemWaypointsResponse;

const ship = (symbol: string, over: { system?: string; waypoint?: string; status?: string; destination?: string } = {}) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: over.system ?? "X1-A",
      waypointSymbol: over.waypoint ?? "X1-A-C3",
      status: over.status ?? "IN_ORBIT",
      flightMode: "CRUISE",
      route: {
        origin: { symbol: over.waypoint ?? "X1-A-C3" },
        destination: { symbol: over.destination ?? over.waypoint ?? "X1-A-C3" },
        departureTime: "2026-12-10T08:00:00.000Z",
        arrival: "2099-01-01T01:00:00.000Z",
      },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40 },
  }) as unknown as Ship;

const task = (taskKind: ShipTask["taskKind"] = "mining", failureCount = 0) =>
  ({ shipSymbol: "x", taskKind, phase: "EXTRACT", failureCount, unrelatedFailureCount: 0 }) as ShipTask;

const anomaly = (dedupeKey: string, detectedAt: string, detail: Anomaly["detail"] = {}, type = "consecutive_failures"): Anomaly =>
  ({ id: `${dedupeKey}@${detectedAt}`, type, dedupeKey, detectedAt, detail, deliveredAt: null, deliveryAttempts: 0 });

interface World {
  agent: Partial<Agent> | "fail" | "pending";
  ships: Ship[];
  tasks: Record<string, ShipTask | null | "fail">;
  rollups: number[] | null | "fail";
  digest: Anomaly[] | null | "fail";
  status: { status: string; mode: string | null } | "fail";
}
let world: World;
const baseWorld = (): World => ({
  agent: { headquarters: "X1-A-A1", credits: 1 },
  ships: [ship("S-1")],
  tasks: { "S-1": task() },
  rollups: [1234.4, 100, 100],
  digest: [
    anomaly("ship-1", "2026-12-10T10:00:00Z", { shipSymbol: "S-1", reason: "stuck" }),
    anomaly("ship-1", "2026-12-10T09:00:00Z", { shipSymbol: "S-1", reason: "stuck" }),
    anomaly("fleet", "2026-12-10T08:00:00Z", {}, "earnings_stalled"),
  ],
  status: { status: "armed", mode: "shadow" },
});

let client: QueryClient;
function stub() {
  vi.spyOn(agentService, "getAgent").mockImplementation(() =>
    world.agent === "fail"
      ? Promise.reject(new Error("agent down"))
      : world.agent === "pending"
        ? new Promise(() => undefined)
        : Promise.resolve(world.agent as Agent),
  );
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(world.ships));
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  // One read answers every ship: a ship with a null task is not in the answer, and a "fail" fails the whole read.
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() => {
    const entries = Object.entries(world.tasks);
    if (entries.some(([, t]) => t === "fail")) return Promise.reject(new Error("task down"));
    return Promise.resolve(entries.flatMap(([shipSymbol, t]) => (t && t !== "fail" ? [{ ...t, shipSymbol }] : [])));
  });
  vi.spyOn(automationService, "getStatus").mockImplementation(() =>
    world.status === "fail" ? Promise.reject(new Error("down")) : Promise.resolve(world.status as never),
  );
  vi.spyOn(automationService, "getMetricsContext").mockImplementation(() =>
    world.rollups === "fail"
      ? Promise.reject(new Error("down"))
      : Promise.resolve(world.rollups === null ? null : ({ rollups: world.rollups.map((creditsPerHour, i) => ({ creditsPerHour, windowEnd: `2026-12-10T${String(12 - i).padStart(2, "0")}:00:00Z` })), events: [] } as never)),
  );
  vi.spyOn(automationService, "getAnomaliesDigest").mockImplementation(() =>
    world.digest === "fail"
      ? Promise.reject(new Error("down"))
      : Promise.resolve(world.digest === null ? null : { anomalies: world.digest, events: [] }),
  );
}

function mount(ui: ReactNode = <OverviewSection system={null} />, operator: Operator = signedIn) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={operator}>{ui}</OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
}

const band = () => {
  const el = document.querySelector<HTMLElement>(".lcars-overview-strip");
  if (!el) throw new Error("no strip");
  return el;
};
const bandValues = () => [...band().querySelectorAll(".lcars-overview-strip__value")].map((e) => e.textContent);
let fetchCalls: string[];
const trigger = () => {
  const el = document.querySelector<HTMLButtonElement>(".lcars-autopilot__trigger");
  if (!el) throw new Error("no autopilot trigger");
  return el;
};
const menuFacts = () => [...document.querySelectorAll(".lcars-autopilot__facts dd")].map((d) => d.textContent);
const credits = (n: number) => `${n.toLocaleString()} cr/h`;
const tab = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const first = (container: HTMLElement, selector: string): Element => {
  const found = container.querySelector(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const waypointGroup = (container: HTMLElement, type: string): Element => {
  const found = [...container.querySelectorAll(".lcars-map__waypoint")].find((g) =>
    g.querySelector("use")?.getAttribute("href")?.startsWith(`#wp-${type}-`),
  );
  if (!found) throw new Error(`no ${type} on the map`);
  return found;
};

beforeEach(() => {
  resetPanelHidden();
  world = baseWorld();
  window.location.hash = "#/overview";
  installMapSize();
  stub();
  // Anything the service functions did not take is a request: only reads may be sent.
  fetchCalls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    fetchCalls.push(input instanceof Request ? input.method : (init?.method ?? "GET"));
    return Promise.resolve(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
  });
  vi.spyOn(fleetService, "orbit").mockResolvedValue({});
  vi.spyOn(fleetService, "dock").mockResolvedValue({});
  vi.spyOn(fleetService, "navigate").mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  uninstallMapSize();
});

const panel = () => within(screen.getByRole("complementary"));
const shipButton = () => screen.getByRole("button", { name: "S-1 · in orbit" });
const viewOf = () => document.querySelector("svg.lcars-system-map__svg > g")?.getAttribute("transform") ?? "";
const spent = () => ({
  orbit: vi.mocked(fleetService.orbit).mock.calls.length,
  dock: vi.mocked(fleetService.dock).mock.calls.length,
  navigate: vi.mocked(fleetService.navigate).mock.calls.length,
});
const withSystem = (system: string | null, operator: Operator = signedIn) => (
  <QueryClientProvider client={client}>
    <AlertProvider>
      <OperatorContext.Provider value={operator}><OverviewSection system={system} /></OperatorContext.Provider>
    </AlertProvider>
  </QueryClientProvider>
);

describe("OverviewSection strip", () => {
  it("shows the system and its counts at the left, the latest rollup with the mean of that read's rollups and the open problems at the right", async () => {
    mount();
    await waitFor(() => { expect(bandValues()).toEqual([credits(1234), "2"]); });
    expect(band().textContent).toContain(`Average of 3 rollups: ${credits(478)}`);
    expect(within(band()).getByRole("heading", { name: "X1-A" })).toBeTruthy();
    await waitFor(() => { expect(band().textContent).toContain("Waypoints 3"); });
    expect(band().textContent).toContain("Markets 0");
    expect(band().textContent).toContain("Shipyards 0");
    await waitFor(() => { expect(band().textContent).toContain("Ships 1"); });
    // The autopilot's own state is the frame button's, not this strip's.
    expect(band().textContent).not.toContain("Armed");
  });

  it("is the autopilot menu's own answer: same numbers under one client, and the same dashes after a failed refetch", async () => {
    mount(<><OverviewSection system={null} /><AutopilotButton /></>);
    await waitFor(() => { expect(bandValues()).toEqual([credits(1234), "2"]); });
    fireEvent.click(trigger());
    await waitFor(() => { expect(menuFacts()).toEqual([credits(1234), "2"]); });

    world.rollups = "fail";
    world.digest = "fail";
    await act(() => client.refetchQueries());
    await waitFor(() => { expect(menuFacts()).toEqual(["—", "—"]); });
    expect(bandValues()).toEqual(["—", "—"]);
  });

  it("reads the metrics and the digest with no params, and adds no other key for them", async () => {
    mount();
    await waitFor(() => { expect(bandValues()).toEqual([credits(1234), "2"]); });
    const keys = client.getQueryCache().getAll().map((q) => q.queryKey);
    expect(keys.filter((k) => k[0] === "metricsContext")).toEqual([["metricsContext"]]);
    expect(keys.filter((k) => k[0] === "anomaliesDigest")).toEqual([["anomaliesDigest"]]);
    expect(keys.filter((k) => k[0] === "autopilotStatus")).toEqual([]);
    expect(automationService.getMetricsContext).toHaveBeenCalledWith(undefined);
    expect(automationService.getAnomaliesDigest).toHaveBeenCalledWith(undefined);
  });

  it("shows the same open-problem count in the strip, the tab label, the cards and the Status tab", async () => {
    mount(<><OverviewSection system={null} /><StatusTab /></>);
    await waitFor(() => { expect(bandValues()[1]).toBe("2"); });
    fireEvent.click(tab("Problems · 2"));
    const cards = await screen.findAllByRole("listitem");
    expect(cards.filter((c) => c.classList.contains("lcars-overview-problems__card"))).toHaveLength(2);
    expect(await screen.findByText("2 open")).toBeTruthy();
  });

  it("shows the latest credits per hour the Status chart draws as its newest point, for the same rollups", async () => {
    const { container } = mount(<><OverviewSection system={null} /><StatusTab /></>);
    await waitFor(() => { expect(bandValues()[0]).toBe(credits(1234)); });
    // The chart reads the rollups newest first and draws them oldest first: its newest point is the last one, and the strip's number is that point.
    const chart = await waitFor(() => first(container, ".lcars-credits-chart"));
    expect(chart.querySelector(".lcars-credits-chart__end-label")?.textContent).toBe("1.2K");
    expect(chart.querySelector("svg")?.getAttribute("aria-label")).toMatch(/latest 1\.2K$/);
  });

  it.each([
    ["no rollups", { rollups: [], digest: null }],
    ["a null answer", { rollups: null, digest: null }],
    ["failed reads", { rollups: "fail" as const, digest: "fail" as const }],
  ])("shows dashes, never 0, for %s", async (_name, over) => {
    world = { ...world, ...over };
    mount();
    await waitFor(() => { expect(client.getQueryState(queryKeys.anomaliesDigest())?.status).not.toBe("pending"); });
    await waitFor(() => { expect(client.getQueryState(queryKeys.metricsContext())?.status).not.toBe("pending"); });
    expect(bandValues()).toEqual(["—", "—"]);
    expect(band().textContent).toContain("Average —");
    expect(band().textContent).not.toContain("None in the digest");
    // Red means a problem, not "no answer".
    expect(first(band(), ".lcars-overview-strip__cell--grey").textContent).toContain("Open problems");
    expect(band().querySelector(".lcars-overview-strip__cell--problems")).toBeNull();
  });

  it("shows 0 only for a digest that answered with no problems", async () => {
    world.digest = [];
    mount();
    await waitFor(() => { expect(bandValues()[1]).toBe("0"); });
    expect(band().textContent).toContain("None in the digest");
  });

  it("still shows its numbers and the Activity and Problems tabs when there is no map: signed out, a failed waypoints read", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockRejectedValue(new Error("nav down"));
    mount(<OverviewSection system="X1-A" />, signedOut);
    expect(await screen.findByText("nav down")).toBeTruthy();
    expect(bandValues()).toHaveLength(2);
    expect(tab("Activity")).toBeTruthy();
    expect(tab(/^Problems/)).toBeTruthy();
    expect(await screen.findByText("Sign in to see the fleet.")).toBeTruthy();
  });
});

describe("OverviewSection pick in place", () => {
  const ready = async (container: HTMLElement) => {
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });
  };

  it("picks a ship or a waypoint where it is: the hash stays, the panel shows it, only reads are sent", async () => {
    const { container } = mount();
    await ready(container);

    fireEvent.click(first(container, ".lcars-map__ship"));
    expect(window.location.hash).toBe("#/overview");
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));

    fireEvent.click(waypointGroup(container, "GAS_GIANT"));
    expect(window.location.hash).toBe("#/overview");
    expect(panel().getByRole("heading", { name: "C3" })).toBeTruthy();
    expect(spent()).toEqual({ orbit: 0, dock: 0, navigate: 0 });
    expect(fetchCalls.filter((m) => m !== "GET")).toEqual([]);
  });

  it("picks the same way from the keyboard: Enter on a waypoint, Space on a ship", async () => {
    const { container } = mount();
    await ready(container);
    fireEvent.keyDown(screen.getByRole("button", { name: "X1-A-C3 · GAS_GIANT" }), { key: "Enter" });
    expect(panel().getByRole("heading", { name: "C3" })).toBeTruthy();
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    fireEvent.keyDown(shipButton(), { key: " " });
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
    expect(window.location.hash).toBe("#/overview");
  });

  it("clears the pick on a click on empty map and keeps the hash", async () => {
    const { container } = mount();
    await ready(container);
    fireEvent.click(shipButton());
    fireEvent.click(first(container, "svg.lcars-system-map__svg"));
    expect(screen.getByText("Click a ship or a place")).toBeTruthy();
    expect(window.location.hash).toBe("#/overview");
  });

  it("draws only the ships of the shown system, with no mark on any of them until one is picked", async () => {
    world.ships = [ship("S-1"), ship("S-FAR", { system: "X1-Z", waypoint: "X1-Z-A1" })];
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });
    expect(container.querySelector(".lcars-map__ring")).toBeNull();
  });

  it("puts the map and the right panel in the section's body grid", async () => {
    const { container } = mount();
    await ready(container);
    expect(container.querySelector(".lcars-overview__body > .lcars-overview__map .lcars-system-map__canvas")).not.toBeNull();
    expect(container.querySelector(".lcars-overview__body > .lcars-overview__aside")).not.toBeNull();
  });

  it("says why a failed ships read leaves the map without ships, and still draws the map", async () => {
    vi.spyOn(agentService, "getShips").mockRejectedValue(new Error("fleet down"));
    const { container } = mount(<OverviewSection system="X1-A" />);
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    expect(await screen.findByText("Ships not shown: fleet down")).toBeTruthy();
    expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(0);
  });
});

describe("OverviewSection which system", () => {
  const waypointsOf = vi.fn<(system: string) => Promise<SystemWaypointsResponse>>();
  beforeEach(() => {
    waypointsOf.mockReset();
    waypointsOf.mockImplementation((system) =>
      Promise.resolve(system === "X1-A" ? waypoints : ({ data: [{ symbol: `${system}-A1`, type: "PLANET", x: 0, y: 0, traits: [] }] } as unknown as SystemWaypointsResponse)),
    );
    vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation((system) => waypointsOf(system));
  });

  it("opens on the system with the most ships, not the headquarters", async () => {
    world.ships = [ship("S-1"), ship("S-2", { system: "X1-B", waypoint: "X1-B-A1" }), ship("S-3", { system: "X1-B", waypoint: "X1-B-A1" })];
    mount();
    expect(await screen.findByRole("button", { name: "X1-B-A1 · PLANET" })).toBeTruthy();
    expect(waypointsOf).not.toHaveBeenCalledWith("X1-A");
  });

  it("gives a tie to the headquarters system, deciding only once the agent has answered even when the ships came first", async () => {
    world.ships = [ship("S-1"), ship("S-2", { system: "X1-B", waypoint: "X1-B-A1" })];
    let answer: () => void = () => undefined;
    vi.spyOn(agentService, "getAgent").mockImplementation(() => new Promise((resolve) => { answer = () => { resolve({ headquarters: "X1-B-A1" } as Agent); }; }));
    mount();
    await waitFor(() => { expect(agentService.getShips).toHaveBeenCalled(); });
    await act(async () => { await Promise.resolve(); });
    expect(waypointsOf).not.toHaveBeenCalled();
    expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
    act(() => { answer(); });
    expect(await screen.findByRole("button", { name: "X1-B-A1 · PLANET" })).toBeTruthy();
    expect(waypointsOf).not.toHaveBeenCalledWith("X1-A");
  });

  it("holds the decision: a ship that arrives elsewhere later does not move the map or drop the pick", async () => {
    world.ships = [ship("S-1"), ship("S-2", { system: "X1-B", waypoint: "X1-B-A1" })];
    world.agent = { headquarters: "X1-A-A1" };
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    fireEvent.click(await screen.findByRole("button", { name: "S-1 · in orbit" }));
    world.ships = [ship("S-1"), ship("S-2", { system: "X1-B", waypoint: "X1-B-A1" }), ship("S-3", { system: "X1-B", waypoint: "X1-B-A1" })];
    const reads = vi.mocked(agentService.getShips).mock.calls.length;
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => { expect(vi.mocked(agentService.getShips).mock.calls.length).toBeGreaterThan(reads); });
    expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3);
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
  });

  it("decides again after a visit to another system: #/overview, then #/system/B, then #/overview", async () => {
    const view = mount(<OverviewSection system={null} />);
    expect(await screen.findByRole("button", { name: "X1-A-C3 · GAS_GIANT" })).toBeTruthy();
    view.rerender(withSystem("X1-B"));
    expect(await screen.findByRole("button", { name: "X1-B-A1 · PLANET" })).toBeTruthy();
    world.ships = [ship("S-1", { system: "X1-B", waypoint: "X1-B-A1" })];
    await act(async () => { await client.invalidateQueries(); });
    view.rerender(withSystem(null));
    expect(await screen.findByRole("button", { name: "X1-B-A1 · PLANET" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "X1-A-C3 · GAS_GIANT" })).toBeNull();
  });

  it("opens on the headquarters system with no ships to count, and encodes it in the read", async () => {
    world.ships = [];
    world.agent = { headquarters: "X1-A B/C-A1" };
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(1); });
    expect(navigationService.getSystemWaypoints).toHaveBeenCalledWith("X1-A B/C", "tok");
  });

  it.each([
    ["signed out", () => { /* no change */ }, "Sign in to see your home system.", signedOut],
    ["loading", () => { world.agent = "pending"; }, "Loading…", signedIn],
    ["a failed agent read with no ships", () => { world.agent = "fail"; world.ships = []; }, "agent down", signedIn],
    ["no headquarters and no ships", () => { world.agent = { headquarters: "" }; world.ships = []; }, "No home system known.", signedIn],
  ])("says so, without throwing, when there is no system to draw: %s", async (_name, change, words, operator) => {
    change();
    const { container } = mount(<OverviewSection system={null} />, operator);
    expect(await within(container.querySelector<HTMLElement>(".lcars-overview__map") ?? container).findByText(words)).toBeTruthy();
    expect(container.querySelector(".lcars-system-map__canvas")).toBeNull();
    // The rest of the screen is still there.
    expect(band()).toBeTruthy();
    expect(tab("Activity")).toBeTruthy();
  });

  it("says when the shown system has no waypoints", async () => {
    waypointsOf.mockResolvedValue({ data: [] } as unknown as SystemWaypointsResponse);
    mount();
    expect(await screen.findByText("No waypoints known for X1-A")).toBeTruthy();
  });

  it("keeps a tab chosen while the map still says Loading… once the map is drawn", async () => {
    let answer: () => void = () => undefined;
    waypointsOf.mockImplementation(() => new Promise((resolve) => { answer = () => { resolve(waypoints); }; }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /^Problems/ }));
    await waitFor(() => { expect(waypointsOf).toHaveBeenCalled(); });
    act(() => { answer(); });
    expect(await screen.findByRole("button", { name: "X1-A-C3 · GAS_GIANT" })).toBeTruthy();
    expect(tab(/^Problems/).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("OverviewSection routes", () => {
  function Routed() {
    const route = useRoute();
    return <SectionCell route={route} />;
  }
  const waypointsB = { data: [{ symbol: "X1-B-A1", type: "PLANET", x: 0, y: 0, traits: [] }] } as unknown as SystemWaypointsResponse;

  it("shows the same section for #/system/X1-A and #/overview: the pick survives the hash change both ways, Back and Forward included", async () => {
    mount(<Routed />);
    fireEvent.click(await screen.findByRole("button", { name: "S-1 · in orbit" }));
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();

    act(() => { window.location.hash = "#/system/X1-A"; });
    await waitFor(() => { expect(window.location.hash).toBe("#/system/X1-A"); });
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();

    act(() => { window.history.back(); });
    await waitFor(() => { expect(window.location.hash).toBe("#/overview"); });
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();

    act(() => { window.history.forward(); });
    await waitFor(() => { expect(window.location.hash).toBe("#/system/X1-A"); });
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
  });

  it("drops the pick when the hash moves to a different system", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation((system) => Promise.resolve(system === "X1-A" ? waypoints : waypointsB));
    mount(<Routed />);
    fireEvent.click(await screen.findByRole("button", { name: "S-1 · in orbit" }));
    act(() => { window.location.hash = "#/system/X1-B"; });
    expect(await screen.findByRole("button", { name: "X1-B-A1 · PLANET" })).toBeTruthy();
    expect(screen.getByText("Click a ship or a place")).toBeTruthy();
  });

  it("reads the same things on both routes, and the agent only on #/overview", async () => {
    // Entries that never fetched (a disabled read: no agent on a system route, no symbol yet) are no request; surveys are a local store, never read.
    const keys = () => client.getQueryCache().getAll().filter((q) => q.queryKey[0] !== "surveys" && (q.state.status !== "pending" || q.state.fetchStatus !== "idle")).map((q) => JSON.stringify(q.queryKey)).sort();
    mount(<Routed />);
    await waitFor(() => { expect(bandValues()).toEqual([credits(1234), "2"]); });
    await screen.findByRole("button", { name: "X1-A-C3 · GAS_GIANT" });
    const overviewKeys = keys();
    expect(overviewKeys).toEqual([
      '["agent"]', '["anomaliesDigest"]', '["autopilotStatus"]', '["metricsContext"]', '["shipTasks"]', '["ships"]', '["systemWaypoints","X1-A"]',
    ]);
    cleanup();
    vi.mocked(agentService.getAgent).mockClear();
    window.location.hash = "#/system/X1-A";
    mount(<Routed />);
    await waitFor(() => { expect(bandValues()).toEqual([credits(1234), "2"]); });
    await screen.findByRole("button", { name: "X1-A-C3 · GAS_GIANT" });
    expect(keys()).toEqual(overviewKeys.filter((k) => k !== '["agent"]'));
    expect(agentService.getAgent).not.toHaveBeenCalled();
  });
});

describe("OverviewSection panel tabs", () => {
  it("shows Activity first, with the count in the Problems label, and four tabs", async () => {
    mount();
    expect(await screen.findByText("Ships worth a look")).toBeTruthy();
    expect(tab("Activity").getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => { expect(tab(/^Problems/).textContent).toBe("Problems · 2"); });
    await waitFor(() => { expect(tab(/^Ships/).textContent).toBe("Ships 1"); });
    expect(tab(/^Waypoints/).textContent).toBe("Waypoints 3");
    expect(document.querySelectorAll(".lcars-overview__aside .lcars-joined__block")).toHaveLength(4);
    expect(screen.queryByText(/Plan changes/i)).toBeNull();
    expect(screen.queryByText(/By route/i)).toBeNull();
    expect(screen.queryByText(/chat/i)).toBeNull();
  });

  it("starts on Activity on #/system/<symbol> too", async () => {
    mount(<OverviewSection system="X1-A" />);
    expect(await screen.findByText("Ships worth a look")).toBeTruthy();
    expect(tab("Activity").getAttribute("aria-pressed")).toBe("true");
  });

  it("shows a dash in the Problems label until the digest has answered", async () => {
    world.digest = "fail";
    mount();
    await waitFor(() => { expect(client.getQueryState(queryKeys.anomaliesDigest())?.status).toBe("error"); });
    expect(tab(/^Problems/).textContent).toBe("Problems · —");
  });

  it("mounts only the chosen tab", async () => {
    mount();
    await screen.findByText("Ships worth a look");
    fireEvent.click(tab(/^Problems/));
    expect(await screen.findByText("Consecutive failures")).toBeTruthy();
    expect(screen.queryByText("Ships worth a look")).toBeNull();
    fireEvent.click(tab("Activity"));
    expect(await screen.findByText("Ships worth a look")).toBeTruthy();
    expect(screen.queryByText("Consecutive failures")).toBeNull();
  });

  it("lists the shown system's ships and waypoints on the other two tabs", async () => {
    mount();
    await screen.findByRole("button", { name: "S-1 · in orbit" });
    fireEvent.click(tab(/^Ships/));
    expect(await panel().findByRole("button", { name: /^S-1 / })).toBeTruthy();
    fireEvent.click(tab(/^Waypoints/));
    expect(panel().getAllByRole("button").filter((b) => b.classList.contains("lcars-system__row"))).toHaveLength(3);
  });

  it("goes back to Activity when the shown system changes from one symbol to another, not when the first one settles", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation((system) =>
      Promise.resolve(system === "X1-A" ? waypoints : ({ data: [{ symbol: "X1-B-A1", type: "PLANET", x: 0, y: 0, traits: [] }] } as unknown as SystemWaypointsResponse)),
    );
    const view = mount(<OverviewSection system="X1-A" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Problems/ }));
    await screen.findByRole("button", { name: "X1-A-C3 · GAS_GIANT" });
    expect(tab(/^Problems/).getAttribute("aria-pressed")).toBe("true");
    view.rerender(withSystem("X1-B"));
    await screen.findByRole("button", { name: "X1-B-A1 · PLANET" });
    expect(tab("Activity").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("OverviewSection Activity Manual kind (meta#191)", () => {
  it("draws Manual in the bar with its tan segment and dot", async () => {
    world.ships = [ship("S-1"), ship("S-2")];
    world.tasks = { "S-1": task("mining"), "S-2": { ...task("mining"), manual: true, asteroidWaypoint: "X1-A-F1", contractId: null } };
    mount();
    await waitFor(() => { expect(document.querySelector(".lcars-overview-activity__seg--manual")).not.toBeNull(); });
    const legend = [...document.querySelectorAll(".lcars-overview-activity__legend-item")].map((e) => e.textContent);
    expect(legend).toEqual(["1Mining", "1Manual"]);
    expect(document.querySelector(".lcars-overview-activity__legend-item .lcars-kind-dot--manual")).not.toBeNull();
  });
});

describe("OverviewSection Activity", () => {
  it("draws the fleet's kinds as counts, and lists the ships worth a look with their place", async () => {
    world.ships = [ship("S-1"), ship("S-2"), ship("S-3", { status: "IN_TRANSIT", waypoint: "X1-A-A1", destination: "X1-A-C3" })];
    world.tasks = { "S-1": task("mining", 2), "S-2": null, "S-3": task("scout") };
    mount();
    await waitFor(() => { expect(document.querySelectorAll(".lcars-overview-activity__row")).toHaveLength(3); });
    const rows = [...document.querySelectorAll<HTMLButtonElement>(".lcars-overview-activity__row")];
    expect(rows.map((r) => r.querySelector(".lcars-overview-activity__ship")?.textContent)).toEqual(["S-1", "S-2", "S-3"]);
    expect(rows[0]?.textContent).toContain("Failed 2× in a row");
    expect(rows[0]?.textContent).toContain("X1-A-C3");
    expect(rows[1]?.textContent).toContain("No task");
    expect(rows[2]?.textContent).toContain("→ X1-A-C3");
    expect(screen.getByText(/3 of 3/)).toBeTruthy();
    const legend = [...document.querySelectorAll(".lcars-overview-activity__legend-item")].map((e) => e.textContent);
    expect(legend).toEqual(["1Mining", "1Scout", "1No task"]);
    expect(screen.getByRole("link", { name: "Open the full fleet list ›" }).getAttribute("href")).toBe("#/fleet");
  });

  it("picks the ship of a row on the map, as a row of the Ships tab does, and changes no hash", async () => {
    world.ships = [ship("S-1"), ship("S-2")];
    world.tasks = { "S-1": task("mining", 2), "S-2": null };
    const { container } = mount();
    await screen.findByRole("button", { name: "S-2 · in orbit" });
    fireEvent.click(await screen.findByText("S-2", { selector: ".lcars-overview-activity__ship" }));
    expect(panel().getByRole("heading", { name: "S-2" })).toBeTruthy();
    expect(container.querySelector(".lcars-map__ring--ship")).not.toBeNull();
    expect(window.location.hash).toBe("#/overview");
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    fireEvent.click(await screen.findByText("S-1", { selector: ".lcars-overview-activity__ship" }));
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
    expect(spent()).toEqual({ orbit: 0, dock: 0, navigate: 0 });
  });

  it("lists a ship of another system as a disabled row with the reason, and picks nothing", async () => {
    world.ships = [ship("S-1"), ship("S-FAR", { system: "X1-Z", waypoint: "X1-Z-A1", status: "IN_TRANSIT", destination: "X1-Z-B2" })];
    world.tasks = { "S-1": task("mining"), "S-FAR": task("mining") };
    mount(<OverviewSection system="X1-A" />);
    const far = (await screen.findByText("S-FAR", { selector: ".lcars-overview-activity__ship" })).closest("button");
    expect(far?.disabled).toBe(true);
    expect(far?.title).toBe("S-FAR is not in the system the map shows");
    fireEvent.click(far as HTMLElement);
    expect(screen.getByText("Click a ship or a place")).toBeTruthy();
  });

  it("never calls a task read that did not answer 'No task'", async () => {
    world.tasks = { "S-1": "fail" };
    mount();
    await waitFor(() => { expect(automationService.getShipTasks).toHaveBeenCalled(); });
    expect(await screen.findByText(/No ship stands out; 1 task read has not answered/)).toBeTruthy();
    expect(screen.queryByText("No task")).toBeNull();
    expect(document.querySelector(".lcars-overview-activity__legend")?.textContent).toBe("1Task unknown");
  });

  it.each([
    ["signed out", () => { /* no change */ }, "Sign in to see the fleet.", signedOut],
    ["no ships", () => { world.ships = []; }, "No ships", signedIn],
  ])("says so for %s", async (_name, change, words, operator) => {
    change();
    mount(<OverviewSection system="X1-A" />, operator);
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("shows the error, not an empty fleet, when the ships read failed", async () => {
    vi.spyOn(agentService, "getShips").mockRejectedValue(new Error("fleet down"));
    mount(<OverviewSection system="X1-A" />);
    expect((await screen.findAllByText("fleet down")).length).toBeGreaterThan(0);
    expect(screen.queryByText("No ships")).toBeNull();
  });
});

describe("OverviewSection Problems", () => {
  const open = async () => {
    mount();
    fireEvent.click(tab(/^Problems/));
    await screen.findByText("Earnings stalled");
  };

  it("shows one card per problem, newest first, with what, where and since when", async () => {
    await open();
    const cards = [...document.querySelectorAll(".lcars-overview-problems__card")];
    expect(cards.map((c) => c.querySelector(".lcars-overview-problems__type")?.textContent)).toEqual(["Consecutive failures", "Earnings stalled"]);
    const shipCard = cards[0] as HTMLElement;
    expect(within(shipCard).getByText("S-1 · X1-A-C3")).toBeTruthy();
    // "Since" is the older of the key's two rows, not the newest.
    expect(within(shipCard).getByText(new Date("2026-12-10T09:00:00Z").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }))).toBeTruthy();
    expect(within(shipCard).getByRole("button", { name: "Show S-1 on the map ›" })).toBeTruthy();
    const fleetCard = cards[1] as HTMLElement;
    expect(within(fleetCard).getByText("Whole fleet")).toBeTruthy();
    // A problem with no ship or waypoint picks nothing: it has no pick button at all.
    expect(within(fleetCard).queryByRole("button", { name: /on the map/ })).toBeNull();
  });

  it("picks the ship of a card on the map, and a market problem picks its waypoint", async () => {
    world.digest = [
      anomaly("ship-1", "2026-12-10T10:00:00Z", { shipSymbol: "S-1", reason: "stuck" }),
      anomaly("mkt", "2026-12-10T09:00:00Z", { market: "X1-A-A1" }, "earnings_stalled"),
    ];
    const { container } = mount();
    await screen.findByRole("button", { name: "S-1 · in orbit" });
    fireEvent.click(tab(/^Problems/));
    fireEvent.click(await screen.findByRole("button", { name: "Show X1-A-A1 on the map ›" }));
    expect(panel().getByRole("heading", { name: "A1" })).toBeTruthy();
    expect(container.querySelector(".lcars-map__ring--waypoint")).not.toBeNull();
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    fireEvent.click(tab(/^Problems/));
    fireEvent.click(await screen.findByRole("button", { name: "Show S-1 on the map ›" }));
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
    expect(window.location.hash).toBe("#/overview");
  });

  it("disables the pick of a problem whose ship is not in the shown system, with the reason", async () => {
    world.digest = [anomaly("a", "2026-12-10T10:00:00Z", { shipSymbol: "A/B #1" })];
    mount();
    fireEvent.click(tab(/^Problems/));
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Show A/B #1 on the map ›" });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("A/B #1 is not in the system the map shows");
    expect(screen.getByText("A/B #1")).toBeTruthy();
  });

  it.each([
    ["a null answer", () => { world.digest = null; }, "Anomaly detection isn't configured on this deployment (no webhook set)."],
    ["a failed read", () => { world.digest = "fail"; }, "down"],
    ["no problems", () => { world.digest = []; }, "No open problems"],
  ])("keeps %s apart from the others", async (_name, change, words) => {
    change();
    mount();
    fireEvent.click(tab(/^Problems/));
    expect(await screen.findByText(words)).toBeTruthy();
  });
});

describe("OverviewSection Problems in words", () => {
  const stalled = { reasons: ["no_earnings"], status: "armed", windowMinutes: 60, lastEarnedAt: null };
  const open = async () => {
    world.digest = [anomaly("fleet", "2026-12-10T08:00:00Z", stalled, "earnings_stalled")];
    mount();
    fireEvent.click(tab(/^Problems/));
    await screen.findByText("Earnings stalled");
  };

  it("says what the problem is in one sentence and shows no key=value blob", async () => {
    await open();
    const card = document.querySelector<HTMLElement>(".lcars-overview-problems__card");
    if (!card) throw new Error("no card");
    expect(within(card).getByText("Nothing sold in the last 60 min")).toBeTruthy();
    expect(card.textContent).not.toMatch(/\w+=\S/);
    expect(card.textContent).not.toContain("reasons");
  });

  it("opens the full detail, pretty printed, only on a click", async () => {
    await open();
    expect(document.querySelector("pre")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details: Earnings stalled" }));
    expect(document.querySelector("pre")?.textContent).toBe(JSON.stringify(stalled, null, 2));
  });

  it("falls back to the type with spaces for an unknown type, with no sentence", async () => {
    world.digest = [anomaly("x", "2026-12-10T08:00:00Z", { foo: 1 }, "brand_new_thing")];
    mount();
    fireEvent.click(tab(/^Problems/));
    // Boundary: `closest("li")` is the problem card's own list item in this markup.
    const card = (await screen.findByText("Brand new thing")).closest("li") as HTMLElement;
    expect(card.textContent).not.toMatch(/\w+=\S/);
    expect(card.textContent).not.toContain("foo");
  });
});

describe("OverviewSection hide and show the panel", () => {
  const toggle = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(Hide|Show) panel$/ });
  const canvas = () => document.querySelector(".lcars-system-map__canvas");
  const mounted = async () => {
    const view = mount();
    await waitFor(() => { expect(view.container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });
    return view;
  };

  it("folds the panel away and gives the map the whole width, on the same canvas element, and brings it back with the same tab", async () => {
    await mounted();
    fireEvent.click(tab(/^Problems/));
    const canvasBefore = canvas();
    expect(toggle().textContent).toBe("Hide panel");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(toggle());
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(toggle().textContent).toBe("Show panel");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".lcars-overview__body--full")).not.toBeNull();
    expect(canvas()).toBe(canvasBefore);

    fireEvent.click(toggle());
    expect(canvas()).toBe(canvasBefore);
    expect(tab(/^Problems/).getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".lcars-overview__body--full")).toBeNull();
  });

  it("tells a hidden panel's reader to show it before confirming a course", async () => {
    await mounted();
    fireEvent.click(tab(/^Ships/));
    fireEvent.click(within(screen.getByRole("complementary")).getByRole("button", { name: /S-1/ }));
    fireEvent.click(screen.getByRole("button", { name: /^X1-A-C3 / }));
    expect(screen.getByText("Course drawn · confirm on the right")).toBeTruthy();
    fireEvent.click(toggle());
    expect(screen.getByText("Course drawn · show the panel to confirm")).toBeTruthy();
  });

  it("keeps the map's zoom while it grows and shrinks", async () => {
    await mounted();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const scaleOf = () => /scale\(([^)]+)\)/.exec(viewOf())?.[1];
    const zoom = scaleOf();
    expect(Number(zoom)).toBeGreaterThan(1);

    fireEvent.click(toggle());
    act(() => { resizeMap(1300, 600); });
    expect(scaleOf()).toBe(zoom);
    fireEvent.click(toggle());
    act(() => { resizeMap(960, 600); });
    expect(scaleOf()).toBe(zoom);
  });

  it("keeps the pick, ringed on the map, while the panel is hidden, and shows it again on Show; hiding sends nothing", async () => {
    const { container } = await mounted();
    fireEvent.click(shipButton());
    fireEvent.click(toggle());
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(container.querySelector(".lcars-map__ring--ship")).not.toBeNull();
    // A pick made on the hidden panel's map does not open it.
    fireEvent.click(waypointGroup(container, "GAS_GIANT"));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(container.querySelector(".lcars-map__ring--ship")).not.toBeNull();
    fireEvent.click(toggle());
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
    expect(panel().getByText(/Course to C3/)).toBeTruthy();
    expect(spent()).toEqual({ orbit: 0, dock: 0, navigate: 0 });
    expect(fetchCalls.filter((m) => m !== "GET")).toEqual([]);
  });

  it("holds the choice while the page is open (leaving Overview and coming back), and a reload shows the panel", async () => {
    await mounted();
    fireEvent.click(toggle());
    cleanup();
    await mounted();
    expect(toggle().textContent).toBe("Show panel");
    expect(screen.queryByRole("complementary")).toBeNull();
    cleanup();
    resetPanelHidden(); // a reload
    await mounted();
    expect(toggle().textContent).toBe("Hide panel");
    expect(screen.getByRole("complementary")).toBeTruthy();
  });

  it("holds the choice across the two routes", async () => {
    const view = await mounted();
    fireEvent.click(toggle());
    view.rerender(withSystem("X1-A"));
    expect(toggle().textContent).toBe("Show panel");
  });

  it("uses no storage for the choice", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await mounted();
    fireEvent.click(toggle());
    expect(setItem).not.toHaveBeenCalled();
  });
});
