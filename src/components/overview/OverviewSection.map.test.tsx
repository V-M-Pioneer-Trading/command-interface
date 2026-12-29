import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { NO_CONTROL_SCOPE_REASON, NO_REFRESH_SCOPE_REASON, OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Ship } from "../../api/agentService";
import { automationService, type ShipTask } from "../../api/automationService";
import { ApiError, NotStoredError } from "../../api/client";
import { fleetService } from "../../api/fleetService";
import { navigationService, type GateRefreshResponse, type Market, type SystemWaypointsResponse } from "../../api/navigationService";
import { X1_PZ26 } from "../../map/x1Pz26.fixture";
import { RESERVE_FLOOR_KNOB } from "../autopilot/knobCatalogue";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { resetPanelHidden } from "./panelHidden";
import { resetStartDecision } from "./startDecision";
import { OverviewSection } from "./OverviewSection";
import { fleetEarnings } from "../../testing/earnings";

// The one map on the recorded home system (what the System section's tests covered, moved with its code): every pick path, the course, the filters and the keyboard.

const SYSTEM = "X1-PZ26";
const A1 = "X1-PZ26-A1"; // a planet with a market and moons
const A2 = "X1-PZ26-A2"; // its moon with a market and a shipyard (raw x/y equal A1's)
const C40 = "X1-PZ26-C40"; // a gas giant

const operator = (over: Partial<Operator> = {}): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
  ...over,
});

type Status = "DOCKED" | "IN_ORBIT" | "IN_TRANSIT";
const ship = (symbol: string, status: Status, at: string, system = SYSTEM): Ship =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: system,
      waypointSymbol: at,
      status,
      flightMode: "CRUISE",
      route: {
        origin: { symbol: A1 },
        destination: { symbol: at },
        departureTime: "2099-01-01T00:00:00.000Z",
        arrival: "2099-01-01T00:05:00.000Z",
      },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40 },
  }) as unknown as Ship;

const waypoints = { data: X1_PZ26 } as unknown as SystemWaypointsResponse;
const market = { tradeGoods: [{ symbol: "FOOD", purchasePrice: 4708, sellPrice: 4000 }] } as unknown as Market;

let fleet: Ship[];
let task: ShipTask | null | "fail";
let credits: number;
let alerts: string[];
let fetchCalls: { method: string; url: string }[];
let client: QueryClient;

function mount(symbol = SYSTEM, op: Operator = operator()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  const tree = (sym: string) => (
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={op}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>
          <OverviewSection system={sym} />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>
  );
  const view = render(tree(symbol));
  return { ...view, show: (sym: string) => { view.rerender(tree(sym)); } };
}

const panel = () => within(screen.getByRole("complementary"));
const mapButton = (name: string | RegExp) => screen.getByRole("button", { name });
/** The map is drawn, and the panel shows its Ships tab (the section opens on Activity). */
const ready = async () => {
  await screen.findByRole("button", { name: `${A1} · PLANET` });
  tab(/^Ships/);
};
const flyButton = () => panel().getByRole<HTMLButtonElement>("button", { name: "Fly there" });
const tab = (name: RegExp) => { fireEvent.click(within(screen.getByRole("group", { name: "Overview" })).getByRole("button", { name })); };
const spent = () => ({
  orbit: vi.mocked(fleetService.orbit).mock.calls.length,
  dock: vi.mocked(fleetService.dock).mock.calls.length,
  navigate: vi.mocked(fleetService.navigate).mock.calls.length,
});
/** Picks S-2 (in orbit at A1) and then C40 on the map: a course. */
const plotCourse = async (to = C40, toLabel = "GAS_GIANT") => {
  await ready();
  fireEvent.click(await screen.findByRole("button", { name: "S-2 · in orbit" }));
  fireEvent.click(mapButton(`${to} · ${toLabel}`));
};

/** Picks S-1 (docked at A1) and then C40 on the map: a course for a docked ship. */
const plotDockedCourse = async () => {
  await ready();
  fireEvent.click(await screen.findByRole("button", { name: "S-1 · docked" }));
  fireEvent.click(mapButton(`${C40} · GAS_GIANT`));
};
/** The Fly there button under either of its two readings. */
const flyingButton = () => panel().getByRole<HTMLButtonElement>("button", { name: /^(Fly there|Flying…)$/ });
const courseBlock = () => within(panel().getByRole("region", { name: "Course" }));
const LEAVES_DOCK = "leaves the dock first";

beforeEach(() => {
  resetPanelHidden();
  resetStartDecision();
  installMapSize();
  fleet = [ship("S-1", "DOCKED", A1), ship("S-2", "IN_ORBIT", A1), ship("OTHER-1", "IN_ORBIT", "X1-ZZ9-A1", "X1-ZZ9")];
  task = null;
  credits = 100_000;
  alerts = [];
  fetchCalls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = input instanceof Request ? input : undefined;
    fetchCalls.push({ method: request?.method ?? init?.method ?? "GET", url: request?.url ?? (typeof input === "string" ? input : input instanceof URL ? input.href : "") });
    return Promise.resolve(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
  });
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
  vi.spyOn(agentService, "getAgent").mockImplementation(() => Promise.resolve({ credits } as never));
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  // The list holds the system as charted: a `system` prop that is not listed would run the start rule instead.
  vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [{ symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: [] }] } as never);
  vi.spyOn(navigationService, "getMarket").mockResolvedValue(market);
  vi.spyOn(navigationService, "getShipyard").mockResolvedValue({
    shipTypes: [{ type: "SHIP_MINING_DRONE" }],
    ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }],
  });
  vi.spyOn(agentService, "purchaseShip").mockResolvedValue({} as never);
  vi.spyOn(automationService, "getKnobs").mockResolvedValue([
    { name: RESERVE_FLOOR_KNOB, class: "policy", value: 0, default: 0, min: 0, max: 1e6, description: "" },
  ]);
  // The strip's two reads: not the point of these tests, answered 404 ("not configured").
  vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([[true, 0]]));
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
  vi.spyOn(fleetService, "orbit").mockResolvedValue({});
  vi.spyOn(fleetService, "dock").mockResolvedValue({});
  vi.spyOn(fleetService, "navigate").mockResolvedValue({});
  // One read answers every ship; the fixture's one task belongs to every ship, and null is the empty answer.
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() => {
    const t = task;
    if (t === "fail") return Promise.reject(new ApiError(500, "boom"));
    return Promise.resolve(t ? fleet.map((s) => ({ ...t, shipSymbol: s.symbol })) : []);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  uninstallMapSize();
});

describe("OverviewSection (system) no-data states", () => {
  it("says Loading… while the waypoints load, and draws no map", () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation(() => new Promise(() => undefined));
    mount();
    expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
    expect(document.querySelector("svg.lcars-system-map__svg")).toBeNull();
  });

  it("says the error, never a blank map", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockRejectedValue(new ApiError(502, "gateway down"));
    mount();
    expect(await screen.findByText("gateway down")).toBeTruthy();
    expect(document.querySelector("svg.lcars-system-map__svg")).toBeNull();
  });

  it("says 'No waypoints known for <symbol>' for an empty list, with the strip and the panel still there", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue({ data: [] } as unknown as SystemWaypointsResponse);
    mount();
    expect(await screen.findByText(`No waypoints known for ${SYSTEM}`)).toBeTruthy();
    expect(screen.getByRole("heading", { name: SYSTEM })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "‹ Overview" })).toBeNull();
    expect(panel().getByRole("button", { name: "Activity" })).toBeTruthy();
  });

  it("works signed out: the map, the Ships tab and the Waypoints tab answer from reads that carry no token", async () => {
    mount(SYSTEM, operator({ isSignedIn: false, can: () => false }));
    await ready();
    expect(agentService.getShips).toHaveBeenCalledWith();
    expect(await panel().findByRole("button", { name: /^S-1 / })).toBeTruthy();
    expect(screen.queryByText(/Sign in/)).toBeNull();
    tab(/^Waypoints/);
    expect(panel().getByRole("button", { name: /A1.*Planet/ })).toBeTruthy();
    fireEvent.click(mapButton(`${A1} · PLANET`));
    expect(screen.queryByText(/Sign in/)).toBeNull();
  });
});

describe("OverviewSection (system) panel states", () => {
  it("shows the Ships and Waypoints tabs with counts when nothing is picked, listing only this system's ships", async () => {
    mount();
    await ready();
    await panel().findByRole("button", { name: /^S-1 / });
    expect(panel().queryByRole("button", { name: /^OTHER-1/ })).toBeNull();
    expect(panel().getByRole("button", { name: "Ships 2" })).toBeTruthy();
    const listed = X1_PZ26.filter((w) => w.type !== "ASTEROID" && w.type !== "ENGINEERED_ASTEROID").length;
    expect(panel().getByRole("button", { name: `Waypoints ${String(listed)}` })).toBeTruthy();
    expect(screen.getByText("Click a ship or a place")).toBeTruthy();
  });

  it("lists waypoints in symbol order without the asteroids, with Market and Shipyard marks", async () => {
    mount();
    await ready();
    tab(/^Waypoints/);
    const rows = panel().getAllByRole("button").filter((b) => b.classList.contains("lcars-system__row"));
    expect(rows.some((r) => r.textContent.startsWith("C40"))).toBe(true);
    // asteroids are picked on the map; the asteroid base (it has a market) stays in the list
    expect(rows.every((r) => !/Asteroid(?! base)/i.test(r.textContent))).toBe(true);
    const names = rows.map((r) => r.querySelector(".lcars-system__row-name")?.textContent ?? "");
    expect(names.slice(0, 3)).toEqual(["A1", "A2", "A3"]);
    expect(within(rows[0] ?? document.body).getByText("Market")).toBeTruthy();
  });

  it("says the kind of work per ship, and 'Task unknown' for a read that failed, never 'Idle pool'", async () => {
    task = "fail";
    mount();
    await ready();
    const row = await panel().findByRole("button", { name: /^S-1 / });
    await waitFor(() => { expect(row.textContent).toContain("Task unknown"); });
    expect(row.textContent).not.toContain("Idle pool");
  });

  it("picks a ship from a row exactly as from the map", async () => {
    mount();
    await ready();
    fireEvent.click(await panel().findByRole("button", { name: /^S-2 / }));
    const fromRow = panel().getByRole("heading", { name: "S-2" });
    expect(fromRow).toBeTruthy();
    expect(panel().getByText("In orbit of A1")).toBeTruthy();
    expect(mapButton("S-2 · in orbit").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    expect(screen.getByText("Click a ship or a place")).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: "S-2 · in orbit" }));
    expect(panel().getByRole("heading", { name: "S-2" })).toBeTruthy();
    expect(panel().getByText("In orbit of A1")).toBeTruthy();
    expect(mapButton("S-2 · in orbit").getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the ship panel: kind, where, flight mode, fuel, cargo, the switch, Ship details", async () => {
    task = { taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-PZ26-B1" } as ShipTask;
    mount();
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: "S-1 · docked" }));
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
    expect(panel().getByText("Docked at A1")).toBeTruthy();
    expect(panel().getByText("COMMAND · Frigate")).toBeTruthy();
    expect(panel().getByText("Flight mode CRUISE")).toBeTruthy();
    expect(panel().getByText("50/100")).toBeTruthy();
    expect(panel().getByText("5/40")).toBeTruthy();
    await waitFor(() => { expect(panel().getByText(/Mining · extract/)).toBeTruthy(); });
    expect(panel().getByRole("button", { name: "Docked" }).getAttribute("aria-pressed")).toBe("true");
    expect(panel().getByRole("link", { name: "Ship details ›" }).getAttribute("href")).toBe("#/ship/S-1");
  });

  it("shows a ship under way with 'Under way to' and no course block", async () => {
    fleet = [ship("S-3", "IN_TRANSIT", C40)];
    mount();
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: "S-3 · in transit" }));
    expect(panel().getByText(/Under way to C40/)).toBeTruthy();
    fireEvent.click(mapButton(`${A1} · PLANET`));
    expect(panel().queryByRole("region", { name: "Course" })).toBeNull();
    expect(document.querySelector(".lcars-map__course")).toBeNull();
  });

  it("shows the waypoint panel: type, line, traits, who is here, orbiting bodies, the real distance of every ship", async () => {
    mount();
    await ready();
    await panel().findByRole("button", { name: /^S-1 / });
    fireEvent.click(mapButton(`${A1} · PLANET`));
    expect(panel().getByRole("heading", { name: "A1" })).toBeTruthy();
    expect(panel().getByText("Planet")).toBeTruthy();
    expect(within(panel().getByRole("list", { name: "Tags" })).getByText("Market")).toBeTruthy();
    await panel().findByText("S-1", { selector: ".lcars-system__plain a" });
    expect(panel().getByRole("button", { name: "A2" })).toBeTruthy();
    // A ship at the waypoint is "Here"; one elsewhere gets the real distance of the two raw positions.
    fireEvent.click(mapButton(`${C40} · GAS_GIANT`));
    const a1 = X1_PZ26.find((w) => w.symbol === A1);
    const c40 = X1_PZ26.find((w) => w.symbol === C40);
    if (!a1 || !c40) throw new Error("fixture");
    const units = Math.round(Math.hypot(a1.x - c40.x, a1.y - c40.y));
    expect(await panel().findByRole("button", { name: new RegExp(`^S-2\\s*${String(units)} units`) })).toBeTruthy();
  });

  it("clears the pick on a click on empty map, and a pan drag ending on empty map keeps it", async () => {
    mount();
    await ready();
    fireEvent.click(mapButton(`${A1} · PLANET`));
    const svg = document.querySelector("svg.lcars-system-map__svg");
    if (!svg) throw new Error("no svg");
    fireEvent.pointerDown(svg, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(svg, { buttons: 1, clientX: 170, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(svg, { button: 0, clientX: 170, clientY: 100, pointerId: 1 });
    fireEvent.click(svg);
    expect(panel().getByRole("heading", { name: "A1" })).toBeTruthy();
    fireEvent.click(svg);
    expect(screen.getByText("Click a ship or a place")).toBeTruthy();
  });

  it("picks the same way from the keyboard: Enter on a waypoint, Space on a ship", async () => {
    mount();
    await ready();
    fireEvent.keyDown(mapButton(`${A1} · PLANET`), { key: "Enter" });
    expect(panel().getByRole("heading", { name: "A1" })).toBeTruthy();
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    fireEvent.keyDown(await screen.findByRole("button", { name: "S-2 · in orbit" }), { key: " " });
    expect(panel().getByRole("heading", { name: "S-2" })).toBeTruthy();
  });
});

describe("OverviewSection (system) course", () => {
  it("draws a course with its distance and sends nothing: Cancel, Deselect and empty map end it", async () => {
    mount();
    await plotCourse();
    const course = panel().getByRole("region", { name: "Course" });
    const a1 = X1_PZ26.find((w) => w.symbol === A1);
    const c40 = X1_PZ26.find((w) => w.symbol === C40);
    if (!a1 || !c40) throw new Error("fixture");
    expect(within(course).getByText("Course to C40")).toBeTruthy();
    expect(within(course).getByText(`${String(Math.round(Math.hypot(a1.x - c40.x, a1.y - c40.y)))} units`)).toBeTruthy();
    expect(document.querySelector(".lcars-map__course")).not.toBeNull();
    expect(document.querySelector(".lcars-map__ring--destination")).not.toBeNull();

    fireEvent.click(within(course).getByRole("button", { name: "Cancel" }));
    expect(panel().queryByRole("region", { name: "Course" })).toBeNull();
    expect(document.querySelector(".lcars-map__course")).toBeNull();
    expect(panel().getByRole("heading", { name: "S-2" })).toBeTruthy();

    fireEvent.click(mapButton(`${C40} · GAS_GIANT`));
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    fireEvent.click(await screen.findByRole("button", { name: "S-2 · in orbit" }));
    fireEvent.click(mapButton(`${C40} · GAS_GIANT`));
    const svg = document.querySelector("svg.lcars-system-map__svg");
    if (!svg) throw new Error("no svg");
    fireEvent.click(svg);
    expect(screen.getByText("Click a ship or a place")).toBeTruthy();

    expect(spent()).toEqual({ orbit: 0, dock: 0, navigate: 0 });
    expect(fetchCalls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("replaces the destination on the next waypoint, and says 'Already here' for the ship's own", async () => {
    mount();
    await plotCourse();
    fireEvent.click(mapButton(`${A2} · MOON`));
    expect(panel().getByText("Course to A2")).toBeTruthy();
    fireEvent.click(mapButton(`${A1} · PLANET`));
    expect(panel().getByText("Course to A1")).toBeTruthy();
    expect(panel().getByText("Already here")).toBeTruthy();
    expect(panel().queryByRole("button", { name: "Fly there" })).toBeNull();
  });

  it("ends a moon's course on the moon's own place, not its planet's (raw coordinates are equal)", async () => {
    mount();
    await plotCourse(A2, "MOON");
    const line = document.querySelector(".lcars-map__course");
    const moon = document.querySelector(`.lcars-map__waypoint[aria-label="${A2} · MOON"]`);
    const planet = document.querySelector(`.lcars-map__waypoint[aria-label="${A1} · PLANET"]`);
    const at = (el: Element | null) => /translate\(([-\d.e]+),\s*([-\d.e]+)\)/.exec(el?.getAttribute("transform") ?? "")?.slice(1).map(Number) ?? [];
    expect(at(moon)).not.toEqual(at(planet));
    expect([Number(line?.getAttribute("x2")), Number(line?.getAttribute("y2"))]).toEqual(at(moon));
  });

  it("calls navigate once with the ship and the destination on Fly there, nothing else", async () => {
    mount();
    await plotCourse();
    const fly = flyButton();
    await waitFor(() => { expect(fly.disabled).toBe(false); });
    fireEvent.click(fly);
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(1); });
    expect(fleetService.navigate).toHaveBeenCalledWith("S-2", C40, "tok");
    expect(spent()).toEqual({ orbit: 0, dock: 0, navigate: 1 });
  });

  it("drops the course once the ship is under way, and it does not come back when the ship returns to where it was", async () => {
    mount();
    await plotCourse();
    const fly = flyButton();
    await waitFor(() => { expect(fly.disabled).toBe(false); });
    fleet = [ship("S-1", "DOCKED", A1), ship("S-2", "IN_TRANSIT", C40)];
    fireEvent.click(fly);
    await waitFor(() => { expect(panel().getByText(/Under way to C40/)).toBeTruthy(); });
    expect(panel().queryByRole("region", { name: "Course" })).toBeNull();
    expect(document.querySelector(".lcars-map__course")).toBeNull();

    // Back where it started, in orbit: the old course is gone for good.
    fleet = [ship("S-1", "DOCKED", A1), ship("S-2", "IN_ORBIT", A1)];
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => { expect(panel().getByText("In orbit of A1")).toBeTruthy(); });
    expect(panel().queryByRole("region", { name: "Course" })).toBeNull();
  });

  it("keeps the course after an error and says why", async () => {
    vi.spyOn(fleetService, "navigate").mockRejectedValue(new ApiError(400, "Not enough fuel"));
    mount();
    await plotCourse();
    const fly = flyButton();
    await waitFor(() => { expect(fly.disabled).toBe(false); });
    fireEvent.click(fly);
    await waitFor(() => { expect(alerts).toEqual(["Not enough fuel"]); });
    expect(panel().getByRole("region", { name: "Course" })).toBeTruthy();
    expect(document.querySelector(".lcars-map__course")).not.toBeNull();
  });

  it("disables Fly there with the reason in title when the operator lacks fleet:control", async () => {
    mount(SYSTEM, operator({ can: () => false }));
    await plotCourse();
    const fly = flyButton();
    expect(fly.disabled).toBe(true);
    expect(fly.title).toBe(NO_CONTROL_SCOPE_REASON);
  });

  it("keeps Fly there enabled for a docked ship, and the Orbit switch keeps the course", async () => {
    mount();
    await plotDockedCourse();
    const fly = flyButton();
    await waitFor(() => { expect(fly.disabled).toBe(false); });
    expect(fly.title).toBe("");
    // Orbiting it by the switch keeps the course, and drops the dock line with the dock.
    expect(courseBlock().getByText(LEAVES_DOCK)).toBeTruthy();
    fireEvent.click(panel().getByRole("button", { name: "Orbit" }));
    await waitFor(() => { expect(fleetService.orbit).toHaveBeenCalledWith("S-1", "tok"); });
    fleet = [ship("S-1", "IN_ORBIT", A1), ship("S-2", "IN_ORBIT", A1)];
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => { expect(courseBlock().queryByText(LEAVES_DOCK)).toBeNull(); });
    expect(panel().getByRole("region", { name: "Course" })).toBeTruthy();
    expect(flyButton().disabled).toBe(false);
    expect(spent()).toEqual({ orbit: 1, dock: 0, navigate: 0 });
  });

  it("says 'leaves the dock first' under the distance for a docked ship only: not in orbit, not with 'Already here'", async () => {
    mount();
    await plotDockedCourse();
    const course = panel().getByRole("region", { name: "Course" });
    const distance = within(course).getByText(/ units$/);
    expect(distance.nextElementSibling?.textContent).toBe(LEAVES_DOCK);

    fireEvent.click(mapButton(`${A1} · PLANET`));
    expect(panel().getByText("Already here")).toBeTruthy();
    expect(panel().queryByText(LEAVES_DOCK)).toBeNull();

    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    await plotCourse();
    expect(panel().getByRole("region", { name: "Course" })).toBeTruthy();
    expect(panel().queryByText(LEAVES_DOCK)).toBeNull();
  });

  it("flies a docked ship by orbit first, then navigate, one request each, and nothing else", async () => {
    mount();
    await plotDockedCourse();
    const fly = flyButton();
    await waitFor(() => { expect(fly.disabled).toBe(false); });
    fireEvent.click(fly);
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(1); });
    expect(fleetService.orbit).toHaveBeenCalledExactlyOnceWith("S-1", "tok");
    expect(fleetService.navigate).toHaveBeenCalledWith("S-1", C40, "tok");
    expect(vi.mocked(fleetService.orbit).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(fleetService.navigate).mock.invocationCallOrder[0] ?? 0);
    expect(spent()).toEqual({ orbit: 1, dock: 0, navigate: 1 });
    expect(alerts).toEqual([]);
  });

  it("reads 'Flying…' and stays disabled for the whole orbit-then-navigate sequence", async () => {
    let finishOrbit: () => void = () => undefined;
    let finishNavigate: () => void = () => undefined;
    vi.spyOn(fleetService, "orbit").mockImplementation(() => new Promise((resolve) => { finishOrbit = () => { resolve({}); }; }));
    vi.spyOn(fleetService, "navigate").mockImplementation(() => new Promise((resolve) => { finishNavigate = () => { resolve({}); }; }));
    mount();
    await plotDockedCourse();
    await waitFor(() => { expect(flyButton().disabled).toBe(false); });
    fireEvent.click(flyButton());

    await waitFor(() => { expect(flyingButton().textContent).toBe("Flying…"); });
    expect(flyingButton().disabled).toBe(true);
    expect(spent()).toEqual({ orbit: 1, dock: 0, navigate: 0 });

    act(() => { finishOrbit(); });
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(1); });
    expect(flyingButton().textContent).toBe("Flying…");
    expect(flyingButton().disabled).toBe(true);
    fireEvent.click(flyingButton());
    expect(spent()).toEqual({ orbit: 1, dock: 0, navigate: 1 });

    act(() => { finishNavigate(); });
    await waitFor(() => { expect(flyingButton().textContent).toBe("Fly there"); });
  });

  it("sends no navigate when orbit fails: the alert says why, the course and the pick stay", async () => {
    vi.spyOn(fleetService, "orbit").mockRejectedValue(new ApiError(400, "Ship is busy"));
    mount();
    await plotDockedCourse();
    await waitFor(() => { expect(flyButton().disabled).toBe(false); });
    fireEvent.click(flyButton());
    await waitFor(() => { expect(alerts).toEqual(["Ship is busy"]); });
    expect(spent()).toEqual({ orbit: 1, dock: 0, navigate: 0 });
    expect(panel().getByRole("region", { name: "Course" })).toBeTruthy();
    expect(document.querySelector(".lcars-map__course")).not.toBeNull();
    expect(panel().getByRole("heading", { name: "S-1" })).toBeTruthy();
    await waitFor(() => { expect(flyButton().disabled).toBe(false); });
  });

  it("says why when navigate fails after orbit landed, re-reads the ships, and a second press is a plain navigate", async () => {
    vi.spyOn(fleetService, "orbit").mockImplementation(() => {
      fleet = [ship("S-1", "IN_ORBIT", A1), ship("S-2", "IN_ORBIT", A1)];
      return Promise.resolve({});
    });
    vi.spyOn(fleetService, "navigate").mockRejectedValueOnce(new ApiError(400, "Not enough fuel"));
    mount();
    await plotDockedCourse();
    await waitFor(() => { expect(flyButton().disabled).toBe(false); });
    const reads = vi.mocked(agentService.getShips).mock.calls.length;
    fireEvent.click(flyButton());
    await waitFor(() => { expect(alerts).toEqual(["Not enough fuel"]); });
    await waitFor(() => { expect(vi.mocked(agentService.getShips).mock.calls.length).toBeGreaterThan(reads); });
    await waitFor(() => { expect(panel().getByText("In orbit of A1")).toBeTruthy(); });
    expect(panel().getByRole("region", { name: "Course" })).toBeTruthy();
    expect(panel().queryByText(LEAVES_DOCK)).toBeNull();

    await waitFor(() => { expect(flyButton().disabled).toBe(false); });
    fireEvent.click(flyButton());
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(2); });
    expect(spent()).toEqual({ orbit: 1, dock: 0, navigate: 2 });
  });

  it("keeps Fly there disabled for a docked ship by the scope reason alone, with no reason of its own", async () => {
    mount(SYSTEM, operator({ can: () => false }));
    await plotDockedCourse();
    const fly = flyButton();
    expect(fly.disabled).toBe(true);
    expect(fly.title).toBe(NO_CONTROL_SCOPE_REASON);
  });

  it("sends a docked ship from the waypoint panel the same way: orbit, then navigate", async () => {
    mount();
    await ready();
    fireEvent.click(mapButton(`${C40} · GAS_GIANT`));
    fireEvent.click(await panel().findByRole("button", { name: /^S-1/ }));
    expect(panel().getByText("Course to C40")).toBeTruthy();
    await waitFor(() => { expect(flyButton().disabled).toBe(false); });
    fireEvent.click(flyButton());
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledWith("S-1", C40, "tok"); });
    expect(fleetService.orbit).toHaveBeenCalledExactlyOnceWith("S-1", "tok");
  });

  it("sends nothing when a docked ship is picked, a course drawn and then cancelled or deselected", async () => {
    mount();
    await plotDockedCourse();
    fireEvent.click(within(panel().getByRole("region", { name: "Course" })).getByRole("button", { name: "Cancel" }));
    expect(panel().queryByRole("region", { name: "Course" })).toBeNull();
    fireEvent.click(mapButton(`${C40} · GAS_GIANT`));
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    expect(spent()).toEqual({ orbit: 0, dock: 0, navigate: 0 });
    expect(fetchCalls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("disables Fly there while another action of the ship runs", async () => {
    let finish: () => void = () => undefined;
    vi.spyOn(fleetService, "dock").mockImplementation(() => new Promise((resolve) => { finish = () => { resolve({}); }; }));
    mount();
    await plotCourse();
    const fly = flyButton();
    await waitFor(() => { expect(fly.disabled).toBe(false); });
    fireEvent.click(panel().getByRole("button", { name: "Docked" }));
    await waitFor(() => { expect(fly.disabled).toBe(true); });
    expect(fly.title).toBe("Another action is running");
    act(() => { finish(); });
  });

  it("sends a ship from the waypoint panel: the same state as picking the ship and then the waypoint", async () => {
    mount();
    await ready();
    fireEvent.click(mapButton(`${C40} · GAS_GIANT`));
    fireEvent.click(await panel().findByRole("button", { name: /^S-2/ }));
    expect(panel().getByRole("heading", { name: "S-2" })).toBeTruthy();
    expect(panel().getByText("Course to C40")).toBeTruthy();
    expect(document.querySelector(".lcars-map__course")).not.toBeNull();
    expect(spent().navigate).toBe(0);
  });
});

describe("OverviewSection (system) market and shipyard", () => {
  it("reads the market on click only, and shows no Shipyard link or tab for a waypoint without the trait", async () => {
    mount();
    await ready();
    fireEvent.click(mapButton(`${A1} · PLANET`));
    expect(panel().getByRole<HTMLButtonElement>("button", { name: /^Shipyard/ }).disabled).toBe(true);
    expect(navigationService.getMarket).not.toHaveBeenCalled();
    fireEvent.click(panel().getByRole("button", { name: /^Market/ }));
    expect(await screen.findByRole("button", { name: /^Food/ })).toBeTruthy();
    expect(navigationService.getMarket).toHaveBeenCalledWith(A1);
  });

  it("gives a waypoint with a market and a shipyard the three rows, Map chosen, and buys nothing before Confirm", async () => {
    mount();
    await ready();
    fireEvent.click(mapButton(`${A2} · MOON`));
    const rows = within(panel().getByRole("list", { name: "Place tools" })).getAllByRole("button");
    expect(rows.map((r) => r.querySelector(".lcars-place__tool-name")?.textContent)).toEqual(["Map", "Market", "Shipyard"]);
    expect(rows[0]?.getAttribute("aria-pressed")).toBe("true");
    expect(rows.every((r) => !(r as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByRole("button", { name: /^(Buy|Confirm)/ })).toBeNull();
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
    expect(fetchCalls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("buys a ship from the Shipyard tab of the map's waypoint panel without ever changing the hash (no pushState, no replaceState)", async () => {
    window.history.replaceState(null, "", `#/system/${SYSTEM}`);
    mount();
    await ready();
    fireEvent.click(mapButton(`${A2} · MOON`));
    // The spies go in after the map settled: the start-up replaceRoute would trip them.
    const hash = window.location.hash;
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    fireEvent.click(panel().getByRole("button", { name: /^Shipyard/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Mining drone/ }));
    const buy = screen.getByRole<HTMLButtonElement>("button", { name: "Buy" });
    await waitFor(() => { expect(buy.disabled).toBe(false); });
    fireEvent.click(buy);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledWith("SHIP_MINING_DRONE", A2, "tok"); });
    await waitFor(() => { expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull(); });
    expect(window.location.hash).toBe(hash);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    window.history.replaceState(null, "", "#");
  });

  it("says the market lists no goods for an answer with none", async () => {
    vi.spyOn(navigationService, "getMarket").mockResolvedValue({ tradeGoods: [] } as unknown as Market);
    mount();
    await ready();
    fireEvent.click(mapButton(`${A1} · PLANET`));
    fireEvent.click(panel().getByRole("button", { name: /^Market/ }));
    expect(await screen.findByText("The market lists no goods.")).toBeTruthy();
  });
});

describe("OverviewSection (system) filters", () => {
  const filter = (name: RegExp) => within(screen.getByRole("group", { name: "Show on map" })).getByRole("button", { name });

  it("has one block per type that occurs, labelled with its count, all on at the start, under the map", async () => {
    mount();
    await ready();
    const group = screen.getByRole("group", { name: "Show on map" });
    expect(group.closest(".lcars-system-canvas__bar")).not.toBeNull();
    const labels = within(group).getAllByRole("button").map((b) => b.textContent);
    expect(labels).toContain(`ASTEROID ${String(X1_PZ26.filter((w) => w.type === "ASTEROID").length)}`);
    expect(labels).toContain("PLANET 7");
    expect(labels.every((l) => !l.endsWith(" 0"))).toBe(true);
    expect(within(group).getAllByRole("button").every((b) => b.getAttribute("aria-pressed") === "true")).toBe(true);
  });

  it("removes a hidden type from the map and from the tab order, and keeps its rows in the lists", async () => {
    mount();
    await ready();
    fireEvent.click(filter(/^MOON /));
    expect(screen.queryByRole("button", { name: `${A2} · MOON` })).toBeNull();
    expect(document.querySelectorAll(".lcars-map__waypoint[aria-label$='· MOON']")).toHaveLength(0);
    expect(mapButton("S-2 · in orbit")).toBeTruthy();
    tab(/^Waypoints/);
    expect(panel().getByRole("button", { name: /^A2 / })).toBeTruthy();
    fireEvent.click(filter(/^MOON /));
    expect(mapButton(`${A2} · MOON`)).toBeTruthy();
  });

  it("keeps a picked waypoint picked when its type is hidden, without a ring", async () => {
    mount();
    await ready();
    fireEvent.click(mapButton(`${A1} · PLANET`));
    expect(document.querySelector(".lcars-map__ring--waypoint")).not.toBeNull();
    fireEvent.click(filter(/^PLANET /));
    expect(panel().getByRole("heading", { name: "A1" })).toBeTruthy();
    expect(document.querySelector(".lcars-map__ring--waypoint")).toBeNull();
  });

  it("keeps a course's block when its destination type is hidden, and draws no line", async () => {
    mount();
    await plotCourse();
    fireEvent.click(filter(/^GAS GIANT /));
    expect(panel().getByText("Course to C40")).toBeTruthy();
    expect(document.querySelector(".lcars-map__course")).toBeNull();
    fireEvent.click(filter(/^GAS GIANT /));
    expect(document.querySelector(".lcars-map__course")).not.toBeNull();
  });

  it("resets the filters and the pick when the system changes", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation((system) =>
      Promise.resolve(system === SYSTEM ? waypoints : ({ data: [{ symbol: "X1-ZZ9-A1", type: "PLANET", x: 0, y: 0, traits: [] }] } as unknown as SystemWaypointsResponse)),
    );
    const view = mount();
    await ready();
    fireEvent.click(filter(/^PLANET /));
    fireEvent.click(mapButton(`${A2} · MOON`));
    view.show("X1-ZZ9");
    expect(await screen.findByRole("button", { name: "X1-ZZ9-A1 · PLANET" })).toBeTruthy();
    expect(filter(/^PLANET /).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Click a ship or a place")).toBeTruthy();
    view.show(SYSTEM);
    expect(filter(/^PLANET /).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("OverviewSection ship panel manual control (meta#191)", () => {
  const LOCK = "On autopilot. Take manual control first";
  const mining = (manual: boolean) => ({ taskKind: "mining", phase: "EXTRACT", manual, asteroidWaypoint: "X1-A-F1", contractId: null }) as ShipTask;
  const live = (status: "armed" | "paused" | "disarmed" | "aborted", mode: "live" | "shadow" = "live") =>
    vi.spyOn(automationService, "getStatus").mockResolvedValue({ status, mode });
  const pickDocked = async () => {
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: "S-1 · docked" }));
  };

  it("a ship on autopilot reads Take manual control, and its Docked / Orbit switch is disabled with the lock reason", async () => {
    live("armed");
    task = mining(false);
    mount();
    await pickDocked();
    const take = await panel().findByRole<HTMLButtonElement>("button", { name: "Take manual control" });
    expect(take.disabled).toBe(false);
    await waitFor(() => { expect(panel().getByRole("group", { name: "Docked or in orbit" }).title).toBe(LOCK); });
    for (const b of within(panel().getByRole("group", { name: "Docked or in orbit" })).getAllByRole("button")) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("a locked ship's Negotiate contract is drawn on the map panel, disabled with the lock reason", async () => {
    live("armed");
    task = mining(false);
    mount();
    await pickDocked();
    await waitFor(() => { expect(panel().getByRole<HTMLButtonElement>("button", { name: "Negotiate contract" }).title).toBe(LOCK); });
    expect(panel().getByRole<HTMLButtonElement>("button", { name: "Negotiate contract" }).disabled).toBe(true);
  });

  it("a locked ship's Fly there is disabled with the lock reason", async () => {
    live("armed");
    task = mining(false);
    mount();
    await plotCourse();
    await waitFor(() => { expect(flyButton().title).toBe(LOCK); });
    expect(flyButton().disabled).toBe(true);
  });

  it("a manual ship reads Back to autopilot and its controls are enabled", async () => {
    live("armed");
    task = mining(true);
    mount();
    await pickDocked();
    expect((await panel().findByRole<HTMLButtonElement>("button", { name: "Back to autopilot" })).disabled).toBe(false);
    await waitFor(() => { expect(panel().getByRole("group", { name: "Docked or in orbit" }).title).toBe(""); });
    expect(panel().queryByRole("button", { name: "Take manual control" })).toBeNull();
  });

  it("a ship under shadow mode is not locked", async () => {
    live("armed", "shadow");
    task = mining(false);
    mount();
    await pickDocked();
    await panel().findByRole("button", { name: "Take manual control" });
    await waitFor(() => { expect(automationService.getStatus).toHaveBeenCalled(); });
    expect(panel().getByRole("group", { name: "Docked or in orbit" }).title).toBe("");
  });

  it("Take is disabled with the scope reason without fleet:control", async () => {
    live("armed");
    task = mining(false);
    mount(SYSTEM, operator({ can: () => false }));
    await pickDocked();
    const take = await panel().findByRole<HTMLButtonElement>("button", { name: "Take manual control" });
    expect(take.disabled).toBe(true);
    expect(take.title).toBe(NO_CONTROL_SCOPE_REASON);
  });

  it("Take sends the call and the panel switches to Back to autopilot", async () => {
    live("armed");
    task = mining(false);
    const take = vi.spyOn(automationService, "takeManualControl").mockImplementation(() => {
      task = mining(true);
      return Promise.resolve({} as never);
    });
    mount();
    await pickDocked();
    fireEvent.click(await panel().findByRole("button", { name: "Take manual control" }));
    await panel().findByRole("button", { name: "Back to autopilot" });
    expect(take).toHaveBeenCalledTimes(1);
    expect(take.mock.calls[0]?.[0]).toBe("S-1");
  });
});

describe("OverviewSection ship panel leaving the system (meta#342)", () => {
  const protoDialog = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  const atGate = (): Ship => {
    const base = ship("S-GATE", "IN_ORBIT", A1);
    return {
      ...base,
      nav: { ...base.nav, route: { ...base.nav.route, destination: { ...base.nav.route.destination, type: "JUMP_GATE" } } },
      modules: [],
      cooldown: { shipSymbol: "S-GATE", totalSeconds: 0, remainingSeconds: 0, expiration: "" },
    };
  };
  const pickGateShip = async () => {
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: "S-GATE · in orbit" }));
  };

  beforeEach(() => {
    protoDialog.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    protoDialog.close = function close(this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
    fleet = [atGate()];
    vi.spyOn(navigationService, "getSystems").mockResolvedValue({
      data: [
        { symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: ["X1-FAR"], gate: "X1-PZ26-I54" },
        { symbol: "X1-FAR", charted: true, x: 30, y: 40, type: "RED_STAR", connections: [], gate: "X1-FAR-I1" },
      ],
    } as never);
  });
  afterEach(() => {
    delete protoDialog.showModal;
    delete protoDialog.close;
  });

  it("a ship not at a gate gets no Jump or Warp button", async () => {
    fleet = [ship("S-2", "IN_ORBIT", A1)];
    mount();
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: "S-2 · in orbit" }));
    await panel().findByRole("button", { name: "Take manual control" });
    expect(panel().queryByRole("button", { name: "Jump…" })).toBeNull();
    expect(panel().queryByRole("button", { name: "Warp…" })).toBeNull();
  });

  it("a docked ship at a gate has Jump… disabled with \"Not in orbit\" on the map panel", async () => {
    fleet = [{ ...atGate(), nav: { ...atGate().nav, status: "DOCKED" } }];
    mount();
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: "S-GATE · docked" }));
    const open = await panel().findByRole<HTMLButtonElement>("button", { name: "Jump…" });
    expect(open.disabled).toBe(true);
    expect(open.title).toBe("Not in orbit");
  });

  it("Jump… opens a dialog without any request to the game, and Confirm is one jump call", async () => {
    const jump = vi.spyOn(fleetService, "jump").mockImplementation(() => {
      fleet = []; // the ship is in its new system: the map's pick goes, the panel and the dialog unmount
      return Promise.resolve({ data: { transaction: { units: 1, pricePerUnit: 300, totalPrice: 300 } } } as never);
    });
    mount();
    await pickGateShip();
    const open = await panel().findByRole<HTMLButtonElement>("button", { name: "Jump…" });
    await waitFor(() => { expect(open.disabled).toBe(false); });
    const requests = fetchCalls.length;
    fireEvent.click(open);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /X1-FAR/ }));
    expect(jump).not.toHaveBeenCalled();
    expect(fetchCalls.length).toBe(requests);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Jump to X1-FAR" }));
    await waitFor(() => { expect(jump).toHaveBeenCalledTimes(1); });
    expect(jump).toHaveBeenCalledWith("S-GATE", "X1-FAR-I1", "tok");
    // The alert comes from the hook, so it shows although the panel is gone.
    await waitFor(() => { expect(alerts).toEqual(["S-GATE jumped to X1-FAR-I1 · antimatter 1 × 300 = 300 credits"]); });
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(screen.queryByRole("complementary", { name: /S-GATE/ })).toBeNull();
  });
});

// The dialog-only assertions of the Ship screen's old Jump… and Warp… (meta#342, meta#351), moved here with the dialogs
// that kept them (meta#399): the map's ship panel still opens both; the Ship screen's Fly bar has its own bar.
describe("OverviewSection ship panel Jump and Warp dialogs (moved from the Ship screen, meta#399)", () => {
  const protoDialog = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  const LOCK_READY = { expiration: "" };
  const system = (symbol: string, over: Record<string, unknown> = {}) => ({ symbol, charted: true, connections: [], gate: null, x: 0, y: 0, type: "ORANGE_STAR", ...over });
  const galaxy = [
    system(SYSTEM, { connections: ["X1-B", "X1-C"] }),
    system("X1-B", { gate: "X1-B-I1", x: 30, y: 40 }),
    system("X1-C", { gate: null, x: 3, y: 4 }),
    system("X1-D", { charted: false, x: 1, y: 1 }),
  ];
  /** A ship in orbit at a gate with a warp drive. */
  const flier = (over: { gate?: boolean } = {}): Ship => {
    const base = ship("S-GATE", "IN_ORBIT", A1);
    return {
      ...base,
      nav: { ...base.nav, route: { ...base.nav.route, destination: { ...base.nav.route.destination, type: over.gate === false ? "PLANET" : "JUMP_GATE" } } },
      modules: [{ symbol: "MODULE_WARP_DRIVE_I", name: "Warp", description: "", capacity: 0, range: 0, requirements: { power: 0, crew: 0, slots: 1 } }],
      cooldown: { shipSymbol: "S-GATE", totalSeconds: 0, remainingSeconds: 0, ...LOCK_READY },
    };
  };
  const dialog = () => within(screen.getByRole("dialog"));
  const open = async (name: "Jump…" | "Warp…") => {
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: "S-GATE · in orbit" }));
    const button = await panel().findByRole<HTMLButtonElement>("button", { name });
    await waitFor(() => { expect(button.disabled).toBe(false); });
    fireEvent.click(button);
  };

  beforeEach(() => {
    protoDialog.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    protoDialog.close = function close(this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
    fleet = [flier()];
    vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: galaxy } as never);
  });
  afterEach(() => {
    delete protoDialog.showModal;
    delete protoDialog.close;
  });

  it("Jump: a far system whose gate is not stored is listed, disabled, never guessed; Jump stays disabled until one is chosen", async () => {
    mount();
    await open("Jump…");
    const d = dialog();
    expect(d.getByText("X1-B-I1")).toBeTruthy();
    const c = d.getByRole<HTMLButtonElement>("button", { name: /X1-C/ });
    expect(c.disabled).toBe(true);
    expect(c.textContent).toContain("gate not read yet");
    expect(d.getByRole<HTMLButtonElement>("button", { name: "Jump" }).disabled).toBe(true);
  });

  it("Jump: Cancel sends nothing", async () => {
    const jump = vi.spyOn(fleetService, "jump").mockResolvedValue({});
    mount();
    await open("Jump…");
    fireEvent.click(dialog().getByRole("button", { name: /X1-B/ }));
    fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(jump).not.toHaveBeenCalled();
  });

  it("Warp: nearest charted system first with its distance, the fuel and drive range as a hint; the waypoints are read with no token; Confirm is one warp call", async () => {
    fleet = [flier({ gate: false })];
    const warp = vi.spyOn(fleetService, "warp").mockResolvedValue({});
    const stored = vi.mocked(navigationService.getSystemWaypoints);
    mount();
    await open("Warp…");
    const before = stored.mock.calls.length;
    const d = dialog();
    expect(warp).not.toHaveBeenCalled();
    expect(d.getByText(/Fuel 50\/100 · drive range 0/)).toBeTruthy();
    const systems = d.getByRole("list", { name: "Charted systems" });
    expect(within(systems).getAllByRole("button").map((b) => b.textContent)).toEqual(["X1-C5 units", "X1-B50 units"]);
    stored.mockResolvedValueOnce({ data: [{ symbol: "X1-B-Z9", type: "PLANET", x: 1, y: 1, traits: [] }] } as never);
    fireEvent.click(within(systems).getByRole("button", { name: /X1-B/ }));
    await d.findByText("Z9");
    expect(stored.mock.calls.slice(before)).toEqual([["X1-B"]]);
    expect(warp).not.toHaveBeenCalled();
    fireEvent.click(d.getByRole("button", { name: /Z9/ }));
    fireEvent.click(d.getByRole("button", { name: "Warp to X1-B-Z9" }));
    await waitFor(() => { expect(warp).toHaveBeenCalledTimes(1); });
    expect(warp).toHaveBeenCalledWith("S-GATE", "X1-B-Z9", "tok");
  });

  it("Warp: a system whose waypoints are not stored says so and cannot be confirmed", async () => {
    fleet = [flier({ gate: false })];
    const warp = vi.spyOn(fleetService, "warp").mockResolvedValue({});
    mount();
    await open("Warp…");
    vi.mocked(navigationService.getSystemWaypoints).mockRejectedValueOnce(new NotStoredError(401));
    fireEvent.click(dialog().getByRole("button", { name: /X1-B/ }));
    await dialog().findByText("Waypoints of this system are not stored");
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Warp" }).disabled).toBe(true);
    expect(warp).not.toHaveBeenCalled();
  });

  it("a gate with no connections known still opens the dialog: it says why and offers the re-read (meta#351)", async () => {
    vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [system(SYSTEM)] } as never);
    mount();
    await open("Jump…");
    expect(dialog().getByText(/^No connections known: this system's gate was not read yet/)).toBeTruthy();
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Jump" }).disabled).toBe(true);
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Jump" }).title).toBe("Choose a system");
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Re-read gate" }).disabled).toBe(false);
  });

  describe("Re-read gate (meta#351)", () => {
    const answer = (outcome: GateRefreshResponse["outcome"], gate: string | null = null): GateRefreshResponse => ({ outcome, gate });
    const reread = (r: Promise<GateRefreshResponse> = Promise.resolve(answer("UNCHARTED", "X1-PZ26-I54"))) => vi.spyOn(navigationService, "rereadGate").mockReturnValue(r);
    const openJump = async (op: Operator = operator()) => {
      mount(SYSTEM, op);
      await open("Jump…");
    };
    const press = () => { fireEvent.click(dialog().getByRole("button", { name: "Re-read gate" })); };

    it("opening the dialog, and every read, send nothing to the route", async () => {
      const spy = reread();
      await openJump();
      expect(dialog().getByRole("button", { name: "Re-read gate" })).toBeTruthy();
      await waitFor(() => { expect(navigationService.getSystems).toHaveBeenCalled(); });
      expect(spy).not.toHaveBeenCalled();
    });

    it("one press is one call for the ship's system with the session token; a second click while it runs is refused", async () => {
      let settle: (a: GateRefreshResponse) => void = () => undefined;
      const spy = reread(new Promise((resolve) => { settle = resolve; }));
      await openJump();
      press();
      await waitFor(() => { expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Re-read gate" }).disabled).toBe(true); });
      press();
      press();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith(SYSTEM, "tok");
      settle(answer("UNCHARTED", "X1-PZ26-I54"));
      await waitFor(() => { expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Re-read gate" }).disabled).toBe(false); });
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it("READ: the list shows the new connections without a reload, and only the known-systems list is read again", async () => {
      let read = false;
      vi.spyOn(navigationService, "getSystems").mockImplementation(() =>
        Promise.resolve({ data: read ? galaxy : [system(SYSTEM)] } as never),
      );
      const spy = vi.spyOn(navigationService, "rereadGate").mockImplementation(() => { read = true; return Promise.resolve(answer("READ", "X1-PZ26-I54")); });
      await openJump();
      expect(dialog().queryByText("X1-B-I1")).toBeNull();
      const waypointReads = vi.mocked(navigationService.getSystemWaypoints).mock.calls.length;
      press();
      await waitFor(() => { expect(dialog().getByText("X1-B-I1")).toBeTruthy(); });
      expect(dialog().getByText(/^Gate read/)).toBeTruthy();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(vi.mocked(navigationService.getSystemWaypoints).mock.calls.length).toBe(waypointReads);
    });

    it.each([
      ["UNCHARTED", /^Gate still uncharted$/],
      ["UNDER_CONSTRUCTION", /^Gate still under construction$/],
      ["NO_GATE", /^No known gate for this system.*reload the page/],
      ["UNREADABLE", /cannot be read/],
    ] as const)("%s says its own sentence", async (outcome, words) => {
      reread(Promise.resolve(answer(outcome)));
      await openJump();
      press();
      expect(await dialog().findByText(words)).toBeTruthy();
      expect(alerts).toEqual([]);
    });

    it("an error shows its text, leaves the list as it was, and is not retried", async () => {
      const spy = vi.spyOn(navigationService, "rereadGate").mockRejectedValue(new ApiError(409, "The universe was reset, click again"));
      await openJump();
      press();
      expect(await dialog().findByText("The universe was reset, click again")).toBeTruthy();
      expect(dialog().getByText("X1-B-I1")).toBeTruthy();
      await waitFor(() => { expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Re-read gate" }).disabled).toBe(false); });
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it("is shown while any target has no stored gate, hidden when every target has one", async () => {
      await openJump();
      expect(dialog().getByRole("button", { name: "Re-read gate" })).toBeTruthy();
      cleanup();
      vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [system(SYSTEM, { connections: ["X1-B"] }), system("X1-B", { gate: "X1-B-I1" })] } as never);
      await openJump();
      await waitFor(() => { expect(dialog().getByText("X1-B-I1")).toBeTruthy(); });
      expect(dialog().queryByRole("button", { name: "Re-read gate" })).toBeNull();
    });

    it("without universe:refresh it is drawn disabled with the reason, and sends nothing", async () => {
      const spy = reread();
      await openJump(operator({ can: (s) => s === "fleet:control" }));
      const button = dialog().getByRole<HTMLButtonElement>("button", { name: "Re-read gate" });
      expect(button.disabled).toBe(true);
      expect(button.title).toBe(NO_REFRESH_SCOPE_REASON);
      fireEvent.click(button);
      expect(spy).not.toHaveBeenCalled();
    });
  });
});
