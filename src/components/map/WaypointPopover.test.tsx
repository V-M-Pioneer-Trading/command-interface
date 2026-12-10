import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService } from "../../api/agentService";
import { navigationService, type Market, type Shipyard, type Waypoint } from "../../api/navigationService";
import { queryKeys } from "../../hooks/queryKeys";
import { WaypointPopover } from "./WaypointPopover";

// Pins the market and shipyard lists and the two-step Buy before they move into a part the Overview popover and the
// System map's waypoint panel share: where the spend path lives must not change what it does.

const operator = (can: boolean): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => can,
});

const yard = { symbol: "X1-A-H1", type: "ORBITAL_STATION", x: 0, y: 0, traits: [{ symbol: "MARKETPLACE" }, { symbol: "SHIPYARD" }] } as unknown as Waypoint;
const market = {
  tradeGoods: [
    { symbol: "IRON_ORE", purchasePrice: 10, sellPrice: 5 },
    { symbol: "FUEL", purchasePrice: 72, sellPrice: 60 },
  ],
} as unknown as Market;
const shipyard = {
  shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }],
  ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }],
} as unknown as Shipyard;

let credits: number;
let alerts: string[];
let client: QueryClient;

function mount(waypoint: Waypoint = yard, can = true) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator(can)}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>
          <WaypointPopover waypoint={waypoint} onClose={() => undefined} />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
}

const openShipyard = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Shipyard" }));
  await screen.findByText("SHIP_MINING_DRONE");
};

beforeEach(() => {
  credits = 5000;
  alerts = [];
  vi.spyOn(navigationService, "getMarket").mockResolvedValue(market);
  vi.spyOn(navigationService, "getShipyard").mockResolvedValue(shipyard);
  vi.spyOn(agentService, "getAgent").mockImplementation(() => Promise.resolve({ credits } as never));
  vi.spyOn(agentService, "purchaseShip").mockResolvedValue({} as never);
});

afterEach(cleanup);

describe("WaypointPopover", () => {
  it("reads nothing until Market or Shipyard is clicked, and offers only what the traits say", () => {
    mount();
    expect(navigationService.getMarket).not.toHaveBeenCalled();
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
    cleanup();

    mount({ ...yard, traits: [] });
    expect(screen.queryByRole("button", { name: "Market" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Shipyard" })).toBeNull();
  });

  it("lists the market's goods with sell and buy price, read for that waypoint", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Market" }));
    expect(await screen.findByText("IRON_ORE — sell 5 / buy 10")).toBeTruthy();
    expect(screen.getByText("FUEL — sell 60 / buy 72")).toBeTruthy();
    expect(navigationService.getMarket).toHaveBeenCalledWith("X1-A-H1");
  });

  it("buys in two steps: Buy opens Confirm (Ncr), Confirm calls purchaseShip with the type, the yard and the token", async () => {
    mount();
    await openShipyard();
    const buy = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" })[0];
    if (!buy) throw new Error("no Buy button");
    await waitFor(() => { expect(buy.disabled).toBe(false); });
    expect(agentService.purchaseShip).not.toHaveBeenCalled();

    fireEvent.click(buy);
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));

    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledTimes(1); });
    expect(agentService.purchaseShip).toHaveBeenCalledWith("SHIP_MINING_DRONE", "X1-A-H1", "tok");
  });

  it("invalidates the ships and the agent after a purchase, and closes the confirmation", async () => {
    mount();
    await openShipyard();
    const spy = vi.spyOn(client, "invalidateQueries");
    const buy = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" })[0];
    if (!buy) throw new Error("no Buy button");
    await waitFor(() => { expect(buy.disabled).toBe(false); });
    fireEvent.click(buy);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));

    await waitFor(() => { expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull(); });
    const keys = spy.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toContainEqual(queryKeys.ships());
    expect(keys).toContainEqual(queryKeys.agent());
  });

  it("disables Confirm with 'Not enough credits' when the agent cannot pay", async () => {
    credits = 100;
    mount();
    await openShipyard();
    await waitFor(() => { expect(vi.mocked(agentService.getAgent)).toHaveBeenCalled(); });
    const buy = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" })[0];
    if (!buy) throw new Error("no Buy button");
    await waitFor(() => { expect(buy.disabled).toBe(false); });
    fireEvent.click(buy);

    const confirm = await screen.findByRole<HTMLButtonElement>("button", { name: "Confirm (3000cr)" });
    await waitFor(() => { expect(confirm.disabled).toBe(true); });
    expect(confirm.title).toBe("Not enough credits");
  });

  it("disables Buy with a reason without fleet:control, and for a type with no price", async () => {
    mount(yard, false);
    await openShipyard();
    const [priced, unpriced] = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" });
    expect(priced?.disabled).toBe(true);
    expect(priced?.title).toBe("Sign in with fleet:control to buy ships");
    expect(unpriced?.disabled).toBe(true);
    expect(unpriced?.title).toBe("Dock a ship here to see price & buy");
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
  });

  it("shows a failed read as an alert, not a list", async () => {
    vi.spyOn(navigationService, "getMarket").mockRejectedValue(new Error("market down"));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Market" }));
    await waitFor(() => { expect(alerts).toEqual(["market down"]); });
    expect(screen.queryByRole("list")).toBeNull();
  });
});
