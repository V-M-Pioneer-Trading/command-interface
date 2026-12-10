import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { SelectionContext } from "../../context/SelectionContext";
import { agentService, type Contract, type Ship } from "../../api/agentService";
import { fleetService, type ShipSurvey } from "../../api/fleetService";
import { navigationService, type Market, type SystemWaypointsResponse } from "../../api/navigationService";
import { ShipDetailPanel } from "./ShipDetailPanel";

// Pins today's panel before its mutations move into a hook: every one of the twelve, with service and arguments.

const SYMBOL = "S-1";
const WAYPOINT = "X1-A-A1";

const operator = (can: boolean): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => can,
});

const ship = (symbol: string, status: "DOCKED" | "IN_ORBIT", waypoint = WAYPOINT) =>
  ({
    symbol,
    nav: {
      systemSymbol: "X1-A",
      waypointSymbol: waypoint,
      status,
      flightMode: "CRUISE",
      route: { destination: { symbol: waypoint } },
    },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40 },
  }) as Ship;

const waypoints = {
  data: [
    { symbol: WAYPOINT, type: "PLANET", traits: [{ symbol: "MARKETPLACE" }] },
    { symbol: "X1-A-B2", type: "MOON", traits: [] },
  ],
} as unknown as SystemWaypointsResponse;

const market = { tradeGoods: [{ symbol: "IRON_ORE", purchasePrice: 10 }] } as unknown as Market;

const contracts = [
  {
    id: "contract-123456",
    accepted: true,
    fulfilled: false,
    terms: { deliver: [{ tradeSymbol: "IRON_ORE", destinationSymbol: WAYPOINT, unitsRequired: 10, unitsFulfilled: 0 }] },
  },
] as unknown as Contract[];

const survey = {
  signature: "sig-1",
  symbol: "X1-A-B2",
  size: "SMALL",
  deposits: [{ symbol: "IRON_ORE" }],
  expiration: "2099-01-01T00:00:00.000Z",
} as ShipSurvey;

let client: QueryClient;
let pushAlert: ReturnType<typeof vi.fn>;
let cooldown: unknown;

const mount = ({ status = "DOCKED", can = true, others = [] as Ship[] } = {}) => {
  vi.spyOn(agentService, "getShips").mockResolvedValue([ship(SYMBOL, status as "DOCKED" | "IN_ORBIT"), ...others]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator(can)}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: pushAlert as never, dismiss: () => undefined }}>
          <SelectionContext.Provider value={{ selectedShipSymbol: SYMBOL, setSelectedShipSymbol: () => undefined }}>
            <ShipDetailPanel />
          </SelectionContext.Provider>
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
};

const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  pushAlert = vi.fn();
  cooldown = null;
  vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never);
  vi.spyOn(agentService, "getContracts").mockResolvedValue(contracts);
  vi.spyOn(fleetService, "getCooldown").mockImplementation(() => Promise.resolve(cooldown as never));
  vi.spyOn(fleetService, "getCargo").mockResolvedValue({
    data: { units: 5, capacity: 40, inventory: [{ symbol: "IRON_ORE", units: 5 }] },
  } as never);
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  vi.spyOn(navigationService, "getMarket").mockResolvedValue(market);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ShipDetailPanel mutations, as they are today", () => {
  it("orbit: docked ship, fleetService.orbit(symbol, token)", async () => {
    const orbit = vi.spyOn(fleetService, "orbit").mockResolvedValue({});
    mount({ status: "DOCKED" });
    await waitFor(() => { expect((button("Orbit") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Orbit"));
    await waitFor(() => { expect(orbit).toHaveBeenCalledWith(SYMBOL, "tok"); });
  });

  it("dock: ship in orbit, fleetService.dock(symbol, token)", async () => {
    const dock = vi.spyOn(fleetService, "dock").mockResolvedValue({});
    mount({ status: "IN_ORBIT" });
    await waitFor(() => { expect((button("Dock") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Dock"));
    await waitFor(() => { expect(dock).toHaveBeenCalledWith(SYMBOL, "tok"); });
  });

  it("navigate: pick a waypoint, fleetService.navigate(symbol, waypoint, token)", async () => {
    const navigate = vi.spyOn(fleetService, "navigate").mockResolvedValue({});
    mount({ status: "IN_ORBIT" });
    await waitFor(() => { expect(screen.getByRole("option", { name: /X1-A-B2/ })).toBeTruthy(); });
    fireEvent.change(screen.getByDisplayValue("Select waypoint..."), { target: { value: "X1-A-B2" } });
    fireEvent.click(button("Navigate"));
    await waitFor(() => { expect(navigate).toHaveBeenCalledWith(SYMBOL, "X1-A-B2", "tok"); });
  });

  it("refuel: fleetService.refuel(symbol, token), then an info alert with the units", async () => {
    const refuel = vi.spyOn(fleetService, "refuel").mockResolvedValue({ data: { transaction: { units: 12 } } });
    mount({ status: "DOCKED" });
    await waitFor(() => { expect((button("Refuel") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Refuel"));
    await waitFor(() => { expect(refuel).toHaveBeenCalledWith(SYMBOL, "tok"); });
    await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith("Refueled 12 units", { severity: "info", timeoutMs: 3000 }); });
  });

  it("refuel with nothing to add says so in an info alert", async () => {
    vi.spyOn(fleetService, "refuel").mockResolvedValue({ data: { transaction: { units: 0 } } });
    mount({ status: "DOCKED" });
    await waitFor(() => { expect((button("Refuel") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Refuel"));
    await waitFor(() => {
      expect(pushAlert).toHaveBeenCalledWith("Tank already full (or ship has no fuel tank) — nothing to refuel", { severity: "info" });
    });
  });

  it("extract: ship in orbit, fleetService.extract(symbol, token)", async () => {
    const extract = vi.spyOn(fleetService, "extract").mockResolvedValue({});
    mount({ status: "IN_ORBIT" });
    await waitFor(() => { expect((button("Extract") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Extract"));
    await waitFor(() => { expect(extract).toHaveBeenCalledWith(SYMBOL, "tok"); });
  });

  it("survey, then extract with that survey: fleetService.survey, then extractWithSurvey(symbol, survey, token)", async () => {
    vi.spyOn(fleetService, "survey").mockResolvedValue({ data: { surveys: [survey] } });
    const extractWithSurvey = vi.spyOn(fleetService, "extractWithSurvey").mockResolvedValue({});
    mount({ status: "IN_ORBIT" });
    await waitFor(() => { expect((button("Survey") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Survey"));
    await waitFor(() => { expect(document.querySelector(".lcars-survey-card")).toBeTruthy(); });
    const card = document.querySelector<HTMLElement>(".lcars-survey-card");
    if (!card) throw new Error("no survey card");
    fireEvent.click(within(card).getByRole("button", { name: "Extract" }));
    await waitFor(() => { expect(extractWithSurvey).toHaveBeenCalledWith(SYMBOL, survey, "tok"); });
  });

  it("flight mode: fleetService.setFlightMode(symbol, mode, token)", async () => {
    const setFlightMode = vi.spyOn(fleetService, "setFlightMode").mockResolvedValue({});
    mount({ status: "IN_ORBIT" });
    await waitFor(() => { expect(screen.getByText(`FUEL 50/100`)).toBeTruthy(); });
    fireEvent.click(within(screen.getByRole("group", { name: "Flight mode" })).getByRole("button", { name: "DRIFT" }));
    await waitFor(() => { expect(setFlightMode).toHaveBeenCalledWith(SYMBOL, "DRIFT", "tok"); });
  });

  it("sell: units row, then Confirm, agentService.sell(symbol, good, units, token)", async () => {
    const sell = vi.spyOn(agentService, "sell").mockResolvedValue({} as never);
    mount({ status: "DOCKED" });
    await waitFor(() => { expect((button("Sell") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Sell"));
    expect(sell).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
    fireEvent.click(button("Confirm"));
    await waitFor(() => { expect(sell).toHaveBeenCalledWith(SYMBOL, "IRON_ORE", 3, "tok"); });
  });

  it("deliver: pick a contract, Confirm, fleetService.deliverContract(contract, symbol, good, units, token)", async () => {
    const deliver = vi.spyOn(fleetService, "deliverContract").mockResolvedValue({});
    mount({ status: "DOCKED" });
    await waitFor(() => { expect((button("Deliver") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Deliver"));
    fireEvent.change(screen.getByDisplayValue("Select contract..."), { target: { value: "contract-123456" } });
    fireEvent.click(button("Confirm"));
    await waitFor(() => { expect(deliver).toHaveBeenCalledWith("contract-123456", SYMBOL, "IRON_ORE", 1, "tok"); });
  });

  it("transfer: pick a ship at the same waypoint, Confirm, fleetService.transferCargo(symbol, good, units, target, token)", async () => {
    const transfer = vi.spyOn(fleetService, "transferCargo").mockResolvedValue({});
    mount({ status: "DOCKED", others: [ship("S-2", "DOCKED")] });
    await waitFor(() => { expect((button("Transfer") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Transfer"));
    fireEvent.change(screen.getByDisplayValue("Select ship..."), { target: { value: "S-2" } });
    fireEvent.click(button("Confirm"));
    await waitFor(() => { expect(transfer).toHaveBeenCalledWith(SYMBOL, "IRON_ORE", 1, "S-2", "tok"); });
  });

  it("buy: Buy opens a row and calls nothing; Confirm (Ncr) calls agentService.purchaseCargo(symbol, good, units, token)", async () => {
    const purchase = vi.spyOn(agentService, "purchaseCargo").mockResolvedValue({} as never);
    mount({ status: "DOCKED" });
    await waitFor(() => { expect(screen.getByText("10cr")).toBeTruthy(); });
    fireEvent.click(button("Buy"));
    expect(purchase).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "4" } });
    fireEvent.click(button("Confirm (40cr)"));
    await waitFor(() => { expect(purchase).toHaveBeenCalledWith(SYMBOL, "IRON_ORE", 4, "tok"); });
  });
});

describe("ShipDetailPanel gating, as it is today", () => {
  it("with no fleet:control every action is disabled, flight mode included", async () => {
    mount({ status: "DOCKED", can: false });
    await waitFor(() => { expect(screen.getByText("10cr")).toBeTruthy(); });
    for (const name of ["Orbit", "Dock", "Refuel", "Navigate", "Survey", "Extract", "Sell", "Deliver", "Transfer", "Buy"]) {
      expect((button(name) as HTMLButtonElement).disabled, name).toBe(true);
    }
    for (const b of within(screen.getByRole("group", { name: "Flight mode" })).getAllByRole("button")) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("while one action is in flight the others are disabled", async () => {
    vi.spyOn(fleetService, "orbit").mockReturnValue(new Promise(() => undefined));
    mount({ status: "DOCKED" });
    await waitFor(() => { expect((button("Orbit") as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(button("Orbit"));
    await waitFor(() => { expect((button("Refuel") as HTMLButtonElement).disabled).toBe(true); });
    expect((button("Sell") as HTMLButtonElement).disabled).toBe(true);
  });

  it("a cooldown disables survey and extract", async () => {
    cooldown = { data: { expiration: "2099-01-01T00:00:00.000Z" } };
    mount({ status: "IN_ORBIT" });
    await waitFor(() => { expect((button("Survey") as HTMLButtonElement).disabled).toBe(true); });
    expect((button("Extract") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("ShipDetailPanel Open ship link", () => {
  it("offers one link to the selected ship's screen", async () => {
    mount({ status: "DOCKED" });
    const link = await screen.findByRole("link", { name: "Open ship" });
    expect(link.getAttribute("href")).toBe("#/ship/S-1");
    expect(screen.getAllByRole("link", { name: "Open ship" })).toHaveLength(1);
  });

  it("offers none while no ship is selected", () => {
    client = new QueryClient();
    vi.spyOn(agentService, "getShips").mockResolvedValue([]);
    render(
      <QueryClientProvider client={client}>
        <OperatorContext.Provider value={operator(true)}>
          <AlertContext.Provider value={{ alerts: [], pushAlert: pushAlert as never, dismiss: () => undefined }}>
            <SelectionContext.Provider value={{ selectedShipSymbol: null, setSelectedShipSymbol: () => undefined }}>
              <ShipDetailPanel />
            </SelectionContext.Provider>
          </AlertContext.Provider>
        </OperatorContext.Provider>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("link", { name: "Open ship" })).toBeNull();
  });
});
