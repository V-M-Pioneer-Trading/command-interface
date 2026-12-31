import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../../context/AlertContext";
import { LOG_IN_REASON, NO_CONTROL_SCOPE_REASON, OperatorContext, type Operator } from "../../../context/OperatorContext";
import { agentService, type Ship } from "../../../api/agentService";
import { automationService } from "../../../api/automationService";
import { ApiError } from "../../../api/client";
import { fleetService } from "../../../api/fleetService";
import { marketService, type Market } from "../../../api/marketService";
import { navigationService, type SystemWaypointsResponse } from "../../../api/navigationService";
import { ShipSection } from "../ShipSection";
import { installMapSize, uninstallMapSize } from "../../../testing/mapSize";

/**
 * The Fly tool (meta#396): the system map as the destination picker. The tests that pinned the old Helm (destination list,
 * Navigate, the flight mode group, the small map) moved here and read the new controls: a pick on the map, the mode in
 * the bar, "Fly there".
 */

const WP = "X1-A-A1";
const OTHER = "X1-A-B2";

const operator = (over: Partial<Operator> = {}): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
  ...over,
});

const part = (symbol: string) => ({ symbol, name: `${symbol} name`, description: `${symbol} description` });
type Status = "DOCKED" | "IN_ORBIT" | "IN_TRANSIT";
const ship = (symbol: string, status: Status = "DOCKED", waypoint = WP, extra: Partial<Ship> = {}) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: "X1-A",
      waypointSymbol: waypoint,
      status,
      flightMode: "CRUISE",
      route: {
        origin: { symbol: WP },
        destination: { symbol: waypoint },
        departureTime: "2099-01-01T00:00:00.000Z",
        arrival: "2099-01-01T01:00:00.000Z",
      },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate", moduleSlots: 4, mountingPoints: 2 },
    reactor: part("REACTOR"),
    engine: part("ENGINE"),
    modules: [],
    mounts: [],
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40, inventory: [{ symbol: "IRON_ORE", units: 5 }] },
    cooldown: { shipSymbol: symbol, totalSeconds: 0, remainingSeconds: 0, expiration: "" },
    ...extra,
  }) as unknown as Ship;

const waypoints = {
  data: [
    { symbol: WP, type: "PLANET", x: 0, y: 0, traits: [{ symbol: "MARKETPLACE" }] },
    { symbol: OTHER, type: "MOON", x: 3, y: 4, traits: [] },
    { symbol: "X1-A-C3", type: "ASTEROID", x: 10, y: 10, traits: [{ symbol: "SHIPYARD" }] },
  ],
} as unknown as SystemWaypointsResponse;
const market = { tradeGoods: [{ symbol: "IRON_ORE", purchasePrice: 10, sellPrice: 5 }] } as unknown as Market;

let client: QueryClient;
let fleet: Ship[];
let alerts: string[];

const mount = (op: Operator = operator()) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={op}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>
          <ShipSection symbol="S-1" />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
};

const btn = (name: string | RegExp) => screen.getByRole("button", { name });
const off = (name: string | RegExp) => (btn(name) as HTMLButtonElement).disabled;
const tab = (name: RegExp) => { fireEvent.click(within(screen.getByRole("list", { name: "Ship tools" })).getByRole("button", { name })); };
const found = (selector: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const flyBar = async (): Promise<HTMLElement> => {
  await waitFor(() => { expect(document.querySelector(".lcars-fly__bar")).toBeTruthy(); });
  return found(".lcars-fly__bar");
};
/** A click on a place of the map: a `role="button"` named "<symbol> · <type>". */
const pickPlace = (symbol: string) => { fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${symbol} · `) })); };
/** Mount is done and B2 is picked. */
const choose = async (symbol = OTHER) => { await flyBar(); pickPlace(symbol); };
const modeGroup = () => within(screen.getByRole("group", { name: "Flight mode" }));
const mode = (name: string) => modeGroup().getByRole("button", { name });
const courseText = () => document.querySelector(".lcars-fly__course")?.textContent ?? "";
const openList = () => { fireEvent.click(btn("List of places")); return within(screen.getByRole("dialog", { name: "List of places" })); };
const rowOf = (list: ReturnType<typeof openList>, short: string): HTMLButtonElement => {
  const row = list.getByText(short).closest("button");
  if (!row) throw new Error(`no row ${short}`);
  return row;
};
const flyRow = () => within(screen.getByRole("list", { name: "Ship tools" })).getByRole("button", { name: /^Fly/ });
const calls = () => ({
  orbit: vi.mocked(fleetService.orbit).mock.calls.length,
  mode: vi.mocked(fleetService.setFlightMode).mock.calls.length,
  navigate: vi.mocked(fleetService.navigate).mock.calls.length,
});
const LEAVES = "Leaves the dock first";

beforeEach(() => {
  installMapSize();
  fleet = [ship("S-1")];
  alerts = [];
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
  vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never);
  vi.spyOn(agentService, "getContracts").mockResolvedValue([]);
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
  vi.spyOn(navigationService, "getShipyard").mockRejectedValue(new ApiError(401, "not stored"));
  vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
  vi.spyOn(fleetService, "orbit").mockResolvedValue({});
  vi.spyOn(fleetService, "setFlightMode").mockResolvedValue({});
  vi.spyOn(fleetService, "navigate").mockResolvedValue({});
});
afterEach(() => {
  uninstallMapSize();
  cleanup();
  vi.restoreAllMocks();
});

describe("Fly: the bar", () => {
  it("has no Fly there before a place is picked; a pick shows the course, the dock line for a docked ship, and sends nothing", async () => {
    mount();
    await flyBar();
    expect(screen.getByText(/Click a place to set course/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fly there" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Flight mode" })).toBeNull();
    expect(screen.queryByText(LEAVES)).toBeNull();
    pickPlace(OTHER);
    expect(courseText()).toBe("To B2 · 5 units");
    expect(off("Fly there")).toBe(false);
    expect(screen.getByText(LEAVES)).toBeTruthy();
    expect(screen.queryByText("Go to orbit to set course.")).toBeNull();
    expect(calls()).toEqual({ orbit: 0, mode: 0, navigate: 0 });
  });

  it("keeps the bar's height with or without a pick: the controls are laid out hidden before it, so a pick never moves the map (meta#259)", async () => {
    mount();
    await flyBar();
    const rows = () => [...document.querySelectorAll<HTMLElement>(".lcars-fly__row")];
    expect(rows()).toHaveLength(2);
    expect(rows()[1]?.style.visibility).toBe("hidden");
    expect(rows()[1]?.querySelector("button")).not.toBeNull();
    pickPlace(OTHER);
    expect(rows()).toHaveLength(2);
    expect(rows()[1]?.style.visibility).toBe("");
  });

  it("says nothing about the dock for a ship in orbit", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    mount();
    await choose();
    expect(screen.queryByText(LEAVES)).toBeNull();
    expect(off("Fly there")).toBe(false);
  });

  it("flight mode: four blocks in the order Drift, Stealth, Cruise, Burn, the ship's own preselected; a click on Burn picks it in the bar and sends nothing", async () => {
    mount();
    await choose();
    expect(modeGroup().getAllByRole("button").map((b) => b.textContent)).toEqual(["Drift", "Stealth", "Cruise", "Burn"]);
    expect(mode("Cruise").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(mode("Burn"));
    expect(mode("Burn").getAttribute("aria-pressed")).toBe("true");
    expect(mode("Cruise").getAttribute("aria-pressed")).toBe("false");
    expect(calls()).toEqual({ orbit: 0, mode: 0, navigate: 0 });
  });

  it("shows Cruise preselected for a flight mode it does not know", async () => {
    fleet = [ship("S-1", "DOCKED", WP, { nav: { ...ship("S-1").nav, flightMode: "WARP" } })];
    mount();
    await choose();
    expect(mode("Cruise").getAttribute("aria-pressed")).toBe("true");
  });

  it("preselects the ship's own mode", async () => {
    fleet = [ship("S-1", "DOCKED", WP, { nav: { ...ship("S-1").nav, flightMode: "STEALTH" } })];
    mount();
    await choose();
    expect(mode("Stealth").getAttribute("aria-pressed")).toBe("true");
  });

  it("under way: no Fly there, no mode, the bar says where the ship is bound, and a pick of a place sets no course", async () => {
    fleet = [ship("S-1", "IN_TRANSIT", OTHER)];
    mount();
    const bar = await flyBar();
    expect(within(bar).getByText(/^Under way to X1-A-B2/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fly there" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Flight mode" })).toBeNull();
    pickPlace("X1-A-C3");
    expect(screen.getByRole("status", { name: "Place X1-A-C3" })).toBeTruthy();
    expect(within(bar).getByText(/^Under way to X1-A-B2/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fly there" })).toBeNull();
    expect(document.querySelectorAll(".lcars-map__course")).toHaveLength(0);
  });

  it("under way the card of the destination or of another place states no distance: in transit the ship's waypoint is the destination, so \"0 units\" would be false", async () => {
    fleet = [ship("S-1", "IN_TRANSIT", OTHER)];
    mount();
    await flyBar();
    pickPlace(OTHER);
    const card = screen.getByRole("status", { name: `Place ${OTHER}` });
    expect(card.textContent).not.toMatch(/\d+ units|distance not known|the ship is here/);
    fireEvent.click(screen.getByRole("button", { name: /^S-1 · / }));
    expect(screen.getByRole("status", { name: `Place ${OTHER}` }).textContent).not.toMatch(/units/);
    pickPlace("X1-A-C3");
    expect(screen.getByRole("status", { name: "Place X1-A-C3" }).textContent).not.toMatch(/units/);
  });
});

describe("Fly: the list of places", () => {
  it("lists the system's waypoints with real distances, marks market and shipyard, and filters by type", async () => {
    mount();
    await flyBar();
    const list = openList();
    const text = (symbol: string) => rowOf(list, symbol).textContent;
    expect(text("B2")).toContain("5 units");
    expect(text("C3")).toContain("14 units");
    expect(text("A1")).toContain("HERE");
    expect(text("A1")).toContain("Market");
    expect(text("C3")).toContain("Shipyard");
    const filter = list.getByRole("group", { name: "Waypoint type" });
    expect(within(filter).getAllByRole("button").map((b) => b.textContent)).toEqual(["All 3", "ASTEROID 1", "MOON 1", "PLANET 1"]);
    fireEvent.click(within(filter).getByRole("button", { name: "MOON 1" }));
    expect(list.queryByText("C3")).toBeNull();
    expect(list.getByText("B2")).toBeTruthy();
  });

  it("draws the type filter loose and the flight mode group joined: the modifier is on one group only", async () => {
    mount();
    await choose();
    const list = openList();
    const filter = list.getByRole("group", { name: "Waypoint type" });
    expect(filter.classList.contains("lcars-joined--loose")).toBe(true);
    expect(screen.getByRole("group", { name: "Flight mode" }).classList.contains("lcars-joined--loose")).toBe(false);
    expect(within(filter).getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false", "false", "false"]);
  });

  it("a click on the shown All clears a type choice that left the list, so it stays All when that type returns", async () => {
    mount();
    await flyBar();
    const list = openList();
    const filter = () => list.getByRole("group", { name: "Waypoint type" });
    fireEvent.click(within(filter()).getByRole("button", { name: "MOON 1" }));
    const refetch = async () => { await act(async () => { await client.refetchQueries({ queryKey: ["systemWaypoints"] }); }); };
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue({ data: waypoints.data.filter((w) => w.type !== "MOON") } as unknown as SystemWaypointsResponse);
    await refetch();
    await waitFor(() => { expect(within(filter()).getByRole("button", { name: "All 2" }).getAttribute("aria-pressed")).toBe("true"); });
    fireEvent.click(within(filter()).getByRole("button", { name: "All 2" }));
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
    await refetch();
    await waitFor(() => { expect(within(filter()).getByRole("button", { name: "All 3" }).getAttribute("aria-pressed")).toBe("true"); });
    expect(list.getByText("C3")).toBeTruthy();
  });

  it("choosing a row is the same as a map pick and closes the list; the ship's own row cannot be chosen", async () => {
    mount();
    await flyBar();
    const list = openList();
    expect(rowOf(list, "A1").disabled).toBe(true);
    fireEvent.click(rowOf(list, "B2"));
    expect(screen.queryByRole("dialog", { name: "List of places" })).toBeNull();
    expect(courseText()).toBe("To B2 · 5 units");
    expect(screen.getByRole("status", { name: "Place X1-A-B2" })).toBeTruthy();
    expect(document.querySelectorAll(".lcars-map__course")).toHaveLength(1);
    expect(calls()).toEqual({ orbit: 0, mode: 0, navigate: 0 });
  });

  it("shows a dash for the distance while the ship's waypoint is not in the list, in the list and in the bar", async () => {
    fleet = [ship("S-1", "DOCKED", "X1-A-ZZ")];
    mount();
    await choose();
    expect(courseText()).toBe("To B2");
    const list = openList();
    expect(rowOf(list, "B2").textContent).toContain("—");
  });

  it("measures distances from where the ship is bound, and marks no waypoint HERE", async () => {
    fleet = [ship("S-1", "IN_TRANSIT", OTHER)];
    mount();
    await flyBar();
    const list = openList();
    expect(rowOf(list, "B2").textContent).toContain("0 units");
    expect(list.queryByText("HERE")).toBeNull();
  });
});

describe("Fly there", () => {
  it("sends orbit, then navigate, one request each, and nothing else", async () => {
    mount();
    await choose();
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledExactlyOnceWith("S-1", OTHER, "tok"); });
    expect(fleetService.orbit).toHaveBeenCalledExactlyOnceWith("S-1", "tok");
    expect(vi.mocked(fleetService.orbit).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(fleetService.navigate).mock.invocationCallOrder[0] ?? 0);
    expect(fleetService.setFlightMode).not.toHaveBeenCalled();
    expect(alerts).toEqual([]);
  });

  it("sends no orbit for a ship that is already in orbit", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    mount();
    await choose();
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledExactlyOnceWith("S-1", OTHER, "tok"); });
    expect(calls()).toEqual({ orbit: 0, mode: 0, navigate: 1 });
  });

  it("a docked ship with Burn picked: nothing before the button, then orbit, setFlightMode(BURN), navigate, in that order", async () => {
    const order: string[] = [];
    vi.spyOn(fleetService, "orbit").mockImplementation(() => { order.push("orbit"); return Promise.resolve({}); });
    vi.spyOn(fleetService, "setFlightMode").mockImplementation((_s, m) => { order.push(`mode ${m}`); return Promise.resolve({}); });
    vi.spyOn(fleetService, "navigate").mockImplementation(() => { order.push("navigate"); return Promise.resolve({}); });
    mount();
    await choose();
    fireEvent.click(mode("Burn"));
    expect(order).toEqual([]);
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(order).toEqual(["orbit", "mode BURN", "navigate"]); });
    expect(fleetService.setFlightMode).toHaveBeenCalledExactlyOnceWith("S-1", "BURN", "tok");
    expect(alerts).toEqual([]);
  });

  it("the default mode is not sent: orbit and navigate only", async () => {
    mount();
    await choose();
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(calls()).toEqual({ orbit: 1, mode: 0, navigate: 1 }); });
  });

  it("a ship in orbit with a mode picked: setFlightMode, then navigate, no orbit", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    mount();
    await choose();
    fireEvent.click(mode("Drift"));
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(1); });
    expect(calls()).toEqual({ orbit: 0, mode: 1, navigate: 1 });
    expect(fleetService.setFlightMode).toHaveBeenCalledWith("S-1", "DRIFT", "tok");
  });

  it("a picked mode equal to the ship's own is not sent", async () => {
    mount();
    await choose();
    fireEvent.click(mode("Burn"));
    fireEvent.click(mode("Cruise"));
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(1); });
    expect(calls()).toEqual({ orbit: 1, mode: 0, navigate: 1 });
  });

  it("reads Flying… and stays disabled for the whole orbit-then-navigate sequence", async () => {
    let finishOrbit: () => void = () => undefined;
    let finishNavigate: () => void = () => undefined;
    vi.spyOn(fleetService, "orbit").mockImplementation(() => new Promise((resolve) => { finishOrbit = () => { resolve({}); }; }));
    vi.spyOn(fleetService, "navigate").mockImplementation(() => new Promise((resolve) => { finishNavigate = () => { resolve({}); }; }));
    mount();
    await choose();
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(btn("Flying…")).toBeTruthy(); });
    expect(off("Flying…")).toBe(true);
    expect(calls()).toEqual({ orbit: 1, mode: 0, navigate: 0 });

    act(() => { finishOrbit(); });
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(1); });
    expect(btn("Flying…")).toBeTruthy();
    expect(off("Flying…")).toBe(true);
    fireEvent.click(btn("Flying…"));
    expect(calls()).toEqual({ orbit: 1, mode: 0, navigate: 1 });

    act(() => { finishNavigate(); });
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Flying…" })).toBeNull(); });
    // The course is spent: the bar asks for a place again.
    expect(screen.getByText(/Click a place to set course/)).toBeTruthy();
  });

  it("sends no navigate when orbit fails: the alert says why and the destination stays", async () => {
    vi.spyOn(fleetService, "orbit").mockRejectedValue(new ApiError(400, "Ship is busy"));
    mount();
    await choose();
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(alerts).toEqual(["Ship is busy"]); });
    expect(calls()).toEqual({ orbit: 1, mode: 0, navigate: 0 });
    expect(courseText()).toBe("To B2 · 5 units");
    await waitFor(() => { expect(off("Fly there")).toBe(false); });
  });

  it("says why when navigate fails after orbit landed, and a second press is a plain navigate", async () => {
    vi.spyOn(fleetService, "orbit").mockImplementation(() => {
      fleet = [ship("S-1", "IN_ORBIT")];
      return Promise.resolve({});
    });
    vi.spyOn(fleetService, "navigate").mockRejectedValueOnce(new ApiError(400, "Not enough fuel"));
    mount();
    await choose();
    const reads = vi.mocked(agentService.getShips).mock.calls.length;
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(alerts).toEqual(["Not enough fuel"]); });
    await waitFor(() => { expect(vi.mocked(agentService.getShips).mock.calls.length).toBeGreaterThan(reads); });
    await waitFor(() => { expect(screen.queryByText(LEAVES)).toBeNull(); });
    expect(courseText()).toBe("To B2 · 5 units");

    await waitFor(() => { expect(off("Fly there")).toBe(false); });
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(2); });
    expect(calls()).toEqual({ orbit: 1, mode: 0, navigate: 2 });
  });

  it("the mode lands and navigate fails: exactly one alert, and the ship is read again", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    vi.spyOn(fleetService, "navigate").mockRejectedValue(new ApiError(400, "Not enough fuel"));
    mount();
    await choose();
    fireEvent.click(mode("Burn"));
    const reads = vi.mocked(agentService.getShips).mock.calls.length;
    fireEvent.click(btn("Fly there"));
    await waitFor(() => { expect(alerts).toEqual(["Not enough fuel"]); });
    await waitFor(() => { expect(vi.mocked(agentService.getShips).mock.calls.length).toBeGreaterThan(reads); });
    expect(fleetService.setFlightMode).toHaveBeenCalledExactlyOnceWith("S-1", "BURN", "tok");
    expect(alerts).toHaveLength(1);
  });
});

describe("Fly there is disabled with its reason", () => {
  const reasonOf = () => (btn("Fly there") as HTMLButtonElement).title;
  const modeBlocksOff = () => {
    expect(screen.getByRole("group", { name: "Flight mode" }).title).not.toBe("");
    for (const b of modeGroup().getAllByRole("button")) expect((b as HTMLButtonElement).disabled).toBe(true);
  };

  it("without fleet:control: Fly there, the mode blocks and the group carry the scope reason", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    mount(operator({ can: () => false }));
    await choose();
    expect(off("Fly there")).toBe(true);
    expect(reasonOf()).toBe(NO_CONTROL_SCOPE_REASON);
    expect(screen.getByRole("group", { name: "Flight mode" }).title).toBe(NO_CONTROL_SCOPE_REASON);
    modeBlocksOff();
    fireEvent.click(btn("Fly there"));
    expect(calls()).toEqual({ orbit: 0, mode: 0, navigate: 0 });
  });

  it("signed out: the log-in reason, and a click sends nothing", async () => {
    mount(operator({ isSignedIn: false, can: () => false }));
    await choose();
    expect(off("Fly there")).toBe(true);
    expect(reasonOf()).toBe(LOG_IN_REASON);
    expect(screen.getByRole("group", { name: "Flight mode" }).title).toBe(LOG_IN_REASON);
    modeBlocksOff();
    fireEvent.click(btn("Fly there"));
    expect(calls()).toEqual({ orbit: 0, mode: 0, navigate: 0 });
  });

  it("while another action runs: Another action is running", async () => {
    vi.spyOn(fleetService, "refuel").mockReturnValue(new Promise(() => undefined));
    mount();
    await choose();
    await waitFor(() => { expect(off("Refuel")).toBe(false); });
    fireEvent.click(btn("Refuel"));
    await waitFor(() => { expect(off("Fly there")).toBe(true); });
    expect(reasonOf()).toBe("Another action is running");
    expect(screen.getByRole("group", { name: "Flight mode" }).title).toBe("Another action is running");
    modeBlocksOff();
  });
});

describe("Fly: the place card", () => {
  const extended = {
    data: [
      ...waypoints.data,
      { symbol: "X1-A-D4", type: "PLANET", x: 6, y: 8, traits: [{ symbol: "MARKETPLACE" }, { symbol: "COMMON_METAL_DEPOSITS" }] },
      { symbol: "X1-A-U5", type: "ASTEROID", x: 12, y: 5, traits: [{ symbol: "UNCHARTED" }] },
    ],
  } as unknown as SystemWaypointsResponse;
  beforeEach(() => { vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(extended); });

  it("an uncharted place says it is not known: no deposit, no price, no No market", async () => {
    mount();
    await flyBar();
    const marketReads = vi.mocked(marketService.getMarket).mock.calls.length;
    pickPlace("X1-A-U5");
    const card = screen.getByRole("status", { name: "Place X1-A-U5" });
    expect(card.textContent).toMatch(/not charted/i);
    expect(card.textContent).not.toMatch(/deposit|price|credits|\d\s?cr\b|No market/i);
    expect(within(card).queryByRole("list", { name: "Tags" })).toBeNull();
    expect(vi.mocked(marketService.getMarket).mock.calls.length).toBe(marketReads);
  });

  it("a charted place with a MARKETPLACE trait is tagged Market, with its deposit, and lacks nothing", async () => {
    mount();
    await flyBar();
    const marketReads = vi.mocked(marketService.getMarket).mock.calls.length;
    pickPlace("X1-A-D4");
    const card = within(screen.getByRole("status", { name: "Place X1-A-D4" }));
    const tags = card.getByRole("list", { name: "Tags" });
    const names = within(tags).getAllByRole("listitem").map((li) => li.textContent);
    expect(names).toContain("Market");
    expect(names).toContain("Common metal");
    expect(card.queryByText("No market")).toBeNull();
    expect(vi.mocked(marketService.getMarket).mock.calls.length).toBe(marketReads);
  });

  it("a charted place without a market says No market", async () => {
    mount();
    await choose();
    expect(within(screen.getByRole("status", { name: "Place X1-A-B2" })).getByText("No market")).toBeTruthy();
  });

  it("picking the ship's own place, or the ship, opens its card but sets no course and no destination mark", async () => {
    mount();
    await flyBar();
    pickPlace(WP);
    const card = screen.getByRole("status", { name: `Place ${WP}` });
    expect(card.textContent).toContain("the ship is here");
    expect(screen.queryByText(/^To /, { selector: ".lcars-fly__course" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Fly there" })).toBeNull();
    expect(document.querySelectorAll(".lcars-map__course")).toHaveLength(0);
    pickPlace("X1-A-C3");
    expect(screen.getByRole("status", { name: "Place X1-A-C3" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^S-1 · docked/ }));
    expect(screen.getByRole("status", { name: `Place ${WP}` })).toBeTruthy();
    // The ship's own card changed no course: the earlier pick still stands.
    expect(courseText()).toBe("To C3 · 14 units");
    expect(document.querySelectorAll(".lcars-map__course")).toHaveLength(1);
  });

  it("the card sits in the map canvas under the class that takes no pointer events", async () => {
    mount();
    await choose();
    const card = screen.getByRole("status", { name: "Place X1-A-B2" }).parentElement;
    expect(card?.classList.contains("lcars-map__card")).toBe(true);
    expect(card?.parentElement?.classList.contains("lcars-system-map__canvas")).toBe(true);
  });
});

describe("Fly: the view", () => {
  const view = () => document.querySelector("svg.lcars-system-map__svg > g")?.getAttribute("transform") ?? "";

  it("a click on a place and a click on the ship do not change the map view", async () => {
    mount();
    await flyBar();
    // Zoomed in and panned off-centre: at the fit the pan clamp pins the view, so "unchanged" would prove nothing.
    for (let i = 0; i < 6; i++) fireEvent.click(btn("Zoom in"));
    const svg = found("svg.lcars-system-map__svg");
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    fireEvent.keyDown(svg, { key: "ArrowDown" });
    const before = view();
    expect(before).not.toBe("");
    expect(/scale\(([^)]+)\)/.exec(before)?.[1]).not.toBe("1");

    pickPlace(OTHER);
    expect(courseText()).toContain("To B2");
    expect(view()).toBe(before);
    pickPlace("X1-A-C3");
    expect(courseText()).toContain("To C3");
    expect(view()).toBe(before);
    fireEvent.click(screen.getByRole("button", { name: /^S-1 · docked/ }));
    expect(screen.getByRole("status", { name: `Place ${WP}` })).toBeTruthy();
    expect(view()).toBe(before);
  });
});

describe("Fly: the course", () => {
  it("a click on empty map closes the card but the course stays", async () => {
    mount();
    await choose();
    expect(screen.getByRole("status", { name: "Place X1-A-B2" })).toBeTruthy();
    fireEvent.click(found("svg.lcars-system-map__svg"));
    expect(screen.queryByRole("status", { name: /^Place / })).toBeNull();
    expect(courseText()).toBe("To B2 · 5 units");
    expect(document.querySelectorAll(".lcars-map__course")).toHaveLength(1);
  });

  it("Cancel clears the course and sends nothing", async () => {
    mount();
    await choose();
    fireEvent.click(btn("Cancel"));
    expect(screen.getByText(/Click a place to set course/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Fly there" })).toBeNull();
    expect(document.querySelectorAll(".lcars-map__course")).toHaveLength(0);
    expect(calls()).toEqual({ orbit: 0, mode: 0, navigate: 0 });
  });

  it("the Fly row says the course, not sent yet, also after another tool was opened and Fly is back", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    mount();
    await flyBar();
    expect(flyRow().textContent).not.toContain("not sent yet");
    pickPlace(OTHER);
    expect(flyRow().textContent).toContain("To B2 · 5 units · not sent yet");
    tab(/^Work/);
    expect(document.querySelector(".lcars-fly__bar")).toBeNull();
    expect(flyRow().textContent).toContain("To B2 · 5 units · not sent yet");
    tab(/^Fly/);
    await flyBar();
    expect(courseText()).toBe("To B2 · 5 units");
    expect(flyRow().textContent).toContain("To B2 · 5 units · not sent yet");
    fireEvent.click(btn("Cancel"));
    expect(flyRow().textContent).not.toContain("not sent yet");
  });
});
