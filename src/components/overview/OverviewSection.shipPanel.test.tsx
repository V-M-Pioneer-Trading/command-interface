import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { LOG_IN_REASON, OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Ship } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { fleetService } from "../../api/fleetService";
import { marketService, type Market } from "../../api/marketService";
import { navigationService, type SystemWaypointsResponse } from "../../api/navigationService";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { fleetEarnings } from "../../testing/earnings";
import { resetPanelHidden } from "./panelHidden";
import { resetStartDecision } from "./startDecision";
import { OverviewSection } from "./OverviewSection";

// The ship panel of the map (meta#587): head, state with its switch, the flight modes of a course, the fold, the reads.

const SYSTEM = "X1-AA1";
const at = (name: string) => `${SYSTEM}-${name}`;
const place = (name: string, x: number, traits: string[] = []) => ({ symbol: at(name), systemSymbol: SYSTEM, type: "PLANET", x, y: 0, traits: traits.map((symbol) => ({ symbol })) });
// E50 is the origin; B43 is 339 units from it (the ticket's case), F52 120 and B6 64.
const waypoints = { data: [place("E50", 0, ["MARKETPLACE"]), place("B43", 339), place("F52", -120), place("B6", 64, ["MARKETPLACE"])] } as unknown as SystemWaypointsResponse;
const fuelMarket = { symbol: at("E50"), exchange: [{ symbol: "FUEL" }], tradeGoods: [{ symbol: "FUEL", purchasePrice: 72, sellPrice: 68 }] } as unknown as Market;

const operator = (over: Partial<Operator> = {}): Operator => ({ isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("tok"), can: () => true, ...over });
const visitor = () => operator({ isSignedIn: false, can: () => false });

const ship = (status: "DOCKED" | "IN_ORBIT" | "IN_TRANSIT", fuel: number, over: { flightMode?: string; capacity?: number } = {}): Ship =>
  ({
    symbol: "S-1",
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: SYSTEM,
      waypointSymbol: at("E50"),
      status,
      flightMode: over.flightMode ?? "CRUISE",
      route: { origin: { symbol: at("E50") }, destination: { symbol: at("B43") }, departureTime: "2099-01-01T00:00:00.000Z", arrival: "2099-01-01T00:05:00.000Z" },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    fuel: { current: fuel, capacity: over.capacity ?? 400 },
    cargo: { units: 0, capacity: 40 },
  }) as unknown as Ship;

let current: Ship;

function mount(op: Operator = operator()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={op}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
          <OverviewSection system={SYSTEM} />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
}

const panel = () => within(screen.getByRole("complementary"));
const course = () => within(panel().getByRole("region", { name: "Course" }));
const state = () => within(panel().getByRole("region", { name: "State" }));
const fly = () => course().getByRole<HTMLButtonElement>("button", { name: "Fly there" });
const mode = (name: string) => course().getByRole<HTMLInputElement>("radio", { name: new RegExp(`^${name}`) });
const rowText = (name: string) => mode(name).closest("label")?.textContent;
const hideButton = () => screen.queryByRole("button", { name: /^(Hide|Show) panel$/ });

const pickShip = async () => {
  await screen.findByRole("button", { name: `${at("E50")} · PLANET` });
  fireEvent.click(await screen.findByRole("button", { name: /^S-1 · (docked|in orbit|in transit)/ }));
};
const plot = async (to: string) => {
  await pickShip();
  fireEvent.click(screen.getByRole("button", { name: `${at(to)} · PLANET` }));
};

const commands = () => [vi.mocked(fleetService.orbit), vi.mocked(fleetService.dock), vi.mocked(fleetService.setFlightMode), vi.mocked(fleetService.navigate), vi.mocked(fleetService.refuel)].flatMap((f): unknown[][] => f.mock.calls);

let reads: { mock: { calls: unknown[] } }[];
const readCount = () => reads.reduce((sum, f) => sum + f.mock.calls.length, 0);

beforeEach(() => {
  resetPanelHidden();
  resetStartDecision();
  installMapSize();
  current = ship("IN_ORBIT", 329);
  vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } })));
  reads = [
    vi.mocked(globalThis.fetch),
    vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve([current])),
    vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never),
    vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([[true, 0]])),
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints),
    vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [{ symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: [] }] } as never),
    vi.spyOn(marketService, "getMarket").mockResolvedValue(fuelMarket),
    vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]),
    vi.spyOn(automationService, "getPlannerModel"),
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null),
  ];
  vi.spyOn(fleetService, "orbit").mockResolvedValue({});
  vi.spyOn(fleetService, "dock").mockResolvedValue({});
  vi.spyOn(fleetService, "setFlightMode").mockResolvedValue({});
  vi.spyOn(fleetService, "navigate").mockResolvedValue({});
  vi.spyOn(fleetService, "refuel").mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  uninstallMapSize();
});

describe("ship panel: head", () => {
  it("names the ship as the link to its screen and deselects by ✕; no link or button at the bottom", async () => {
    mount();
    await pickShip();
    expect(panel().getByRole("link", { name: "S-1" }).getAttribute("href")).toBe("#/ship/S-1");
    expect(panel().queryByRole("link", { name: /Ship details/ })).toBeNull();
    expect(panel().getAllByRole("button", { name: "Deselect" })).toHaveLength(1);
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    expect(panel().queryByRole("link", { name: "S-1" })).toBeNull();
  });
});

describe("ship panel: state", () => {
  it("is one sentence with the one switch, and changes in place when Dock answered", async () => {
    mount();
    await pickShip();
    expect(state().getByText("In orbit of E50")).toBeTruthy();
    expect(panel().queryByRole("group", { name: "Docked or in orbit" })).toBeNull();
    expect(state().queryByRole("button", { name: /^Refuel/ })).toBeNull();
    vi.mocked(fleetService.dock).mockImplementation(() => {
      current = ship("DOCKED", 329);
      return Promise.resolve({});
    });
    fireEvent.click(state().getByRole("button", { name: "Dock" }));
    await waitFor(() => { expect(state().getByText("Docked at E50")).toBeTruthy(); });
    expect(state().getByRole("button", { name: "Go to orbit" })).toBeTruthy();
    expect(state().queryByRole("button", { name: "Dock" })).toBeNull();
  });

  it("offers no switch under way", async () => {
    current = ship("IN_TRANSIT", 329);
    mount();
    await pickShip();
    expect(state().getByText("Under way to B43")).toBeTruthy();
    expect(state().queryByRole("button")).toBeNull();
  });

  it("docked: Refuel says the units and the stored market's price, and refuels on the press", async () => {
    current = ship("DOCKED", 329);
    mount();
    await pickShip();
    const refuel = await state().findByRole("button", { name: "Refuel · 71 fuel · 72 cr" });
    expect(marketService.getMarket).toHaveBeenCalledTimes(1);
    expect(marketService.getMarket).toHaveBeenCalledWith(at("E50"));
    expect(commands()).toEqual([]);
    fireEvent.click(refuel);
    await waitFor(() => { expect(fleetService.refuel).toHaveBeenCalledWith("S-1", "tok"); });
  });

  it("says the price is not read yet when nothing is stored", async () => {
    current = ship("DOCKED", 329);
    vi.mocked(marketService.getMarket).mockRejectedValue(new Error("not stored"));
    mount();
    await pickShip();
    expect(await state().findByRole("button", { name: "Refuel · 71 fuel · price not read yet" })).toBeTruthy();
  });
});

describe("ship panel: a course", () => {
  it("339 units on 329 fuel: Cruise 10 short, Drift reaches and is chosen, and Fly there sends Drift", async () => {
    mount();
    await plot("B43");
    expect(course().getByText("339 units")).toBeTruthy();
    expect(rowText("Cruise")).toBe("Cruise339 fuel10 shortown");
    expect(rowText("Stealth")).toBe("Stealth339 fuel10 short");
    expect(rowText("Burn")).toBe("Burn678 fuel349 short");
    expect(rowText("Drift")).toBe("Drift1 fuelreaches");
    expect(mode("Drift").checked).toBe(true);
    expect(mode("Cruise").disabled).toBe(true);
    expect(course().getByText("328 of 400")).toBeTruthy();
    expect(course().getByText(/Cruise is the ship's mode, but the tank is 10 short\. Drift reaches B43 on 1 fuel and takes longer\./)).toBeTruthy();
    expect(commands()).toEqual([]);
    fireEvent.click(fly());
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledWith("S-1", at("B43"), "tok"); });
    expect(fleetService.setFlightMode).toHaveBeenCalledWith("S-1", "DRIFT", "tok");
    expect(fleetService.orbit).not.toHaveBeenCalled();
  });

  it("starts on the own mode when it reaches and sends no mode; another picked mode is sent, a docked ship leaving the dock first", async () => {
    current = ship("DOCKED", 329);
    mount();
    await plot("F52");
    expect(mode("Cruise").checked).toBe(true);
    expect(course().getByText("209 of 400")).toBeTruthy();
    expect(course().queryByText(/short\./)).toBeNull();
    fireEvent.click(mode("Burn"));
    expect(course().getByText("89 of 400")).toBeTruthy();
    fireEvent.click(fly());
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(1); });
    expect(vi.mocked(fleetService.orbit).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(fleetService.setFlightMode).mock.invocationCallOrder[0] ?? 0);
    expect(fleetService.setFlightMode).toHaveBeenCalledWith("S-1", "BURN", "tok");
  });

  it("sends no mode when the chosen one is the ship's own", async () => {
    mount();
    await plot("F52");
    fireEvent.click(fly());
    await waitFor(() => { expect(fleetService.navigate).toHaveBeenCalledTimes(1); });
    expect(fleetService.setFlightMode).not.toHaveBeenCalled();
  });

  it("shuts Fly there with the reason when no mode reaches", async () => {
    current = ship("IN_ORBIT", 0);
    mount();
    await plot("B43");
    expect(fly().disabled).toBe(true);
    expect(fly().title).toBe("No flight mode reaches with the fuel aboard");
    expect(course().getByText(/^The tank is empty\./)).toBeTruthy();
    expect(course().getByText("—")).toBeTruthy();
    for (const name of ["Drift", "Stealth", "Cruise", "Burn"]) expect(mode(name).disabled).toBe(true);
  });

  it("names the nearest market when the place has none that is known to sell fuel", async () => {
    current = ship("DOCKED", 0);
    vi.mocked(marketService.getMarket).mockResolvedValue({ symbol: at("E50"), tradeGoods: [] } as unknown as Market);
    mount();
    await plot("B43");
    expect(await course().findByText(/E50 sells no fuel\. The nearest market is at B6, 64 units away\./)).toBeTruthy();
  });

  it("keeps the visitor's gate", async () => {
    mount(visitor());
    await plot("B43");
    expect(fly().disabled).toBe(true);
    expect(fly().title).toBe(LOG_IN_REASON);
  });

  it.each([
    ["signed in", operator],
    ["a visitor", visitor],
  ])("reads nothing to draw the modes (%s)", async (_who, op) => {
    mount(op());
    await pickShip();
    await waitFor(() => { expect(automationService.getShipTasks).toHaveBeenCalled(); });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const before = readCount();
    fireEvent.click(screen.getByRole("button", { name: `${at("B43")} · PLANET` }));
    expect(rowText("Drift")).toBe("Drift1 fuelreaches");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(readCount()).toBe(before);
    expect(marketService.getMarket).not.toHaveBeenCalled();
    expect(automationService.getPlannerModel).not.toHaveBeenCalled();
  });
});

describe("ship panel: never hidden with a pick", () => {
  it("shows the panel on a pick and offers Hide panel only while nothing is picked", async () => {
    mount();
    await screen.findByRole("button", { name: `${at("E50")} · PLANET` });
    fireEvent.click(screen.getByRole("button", { name: "Hide panel" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "S-1 · in orbit" }));
    expect(screen.getByRole("complementary")).toBeTruthy();
    expect(hideButton()).toBeNull();
    fireEvent.click(panel().getByRole("button", { name: "Deselect" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(hideButton()?.textContent).toBe("Show panel");
    fireEvent.click(screen.getByRole("button", { name: `${at("B43")} · PLANET` }));
    expect(screen.getByRole("complementary")).toBeTruthy();
    expect(hideButton()).toBeNull();
  });
});
