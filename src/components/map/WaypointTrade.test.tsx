import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AlertContext } from "../../context/AlertContext";
import { NotStoredError } from "../../api/client";
import { navigationService, type Market, type Waypoint } from "../../api/navigationService";
import { WaypointTrade } from "./WaypointTrade";

// Pins the market list on `WaypointTrade` itself, the part the System map's waypoint panel mounts. Buying a ship is not
// here: it is the Shipyard tab's, pinned in shipyard/ShipyardTab.test.tsx.

const yard = { symbol: "X1-A-H1", type: "ORBITAL_STATION", x: 0, y: 0, traits: [{ symbol: "MARKETPLACE" }, { symbol: "SHIPYARD" }] } as unknown as Waypoint;
const market = {
  tradeGoods: [
    { symbol: "IRON_ORE", purchasePrice: 10, sellPrice: 5 },
    { symbol: "FUEL", purchasePrice: 72, sellPrice: 60 },
  ],
} as unknown as Market;

let alerts: string[];

function mount(waypoint: Waypoint = yard) {
  return render(
    <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>
      <WaypointTrade waypoint={waypoint} />
    </AlertContext.Provider>,
  );
}

beforeEach(() => {
  alerts = [];
  vi.spyOn(navigationService, "getMarket").mockResolvedValue(market);
});

afterEach(cleanup);

describe("WaypointTrade", () => {
  it("says \"Not stored yet\" as a note, never as an error alert, for a visitor's miss (meta#199)", async () => {
    vi.spyOn(navigationService, "getMarket").mockRejectedValue(new NotStoredError(401));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Market" }));
    expect(await screen.findByText("Not stored yet")).toBeTruthy();
    expect(alerts).toEqual([]);
  });

  it("reads nothing until Market is clicked, offers the Market button only for a waypoint with a market, and never a Shipyard link", () => {
    mount();
    expect(navigationService.getMarket).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Market" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Shipyard/ })).toBeNull();
    cleanup();

    mount({ ...yard, traits: [] });
    expect(screen.queryByRole("button", { name: "Market" })).toBeNull();
  });

  it("offers no Market button when the waypoint has no market", () => {
    mount({ ...yard, symbol: "X1-A/H 1", traits: [{ symbol: "SHIPYARD" }] });
    expect(screen.queryByRole("button", { name: "Market" })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("lists the market's goods with sell and buy price, read for that waypoint", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Market" }));
    expect(await screen.findByText("IRON_ORE — sell 5 / buy 10")).toBeTruthy();
    expect(screen.getByText("FUEL — sell 60 / buy 72")).toBeTruthy();
    expect(navigationService.getMarket).toHaveBeenCalledWith("X1-A-H1");
  });

  it("shows a failed read as an alert, not a list", async () => {
    vi.spyOn(navigationService, "getMarket").mockRejectedValue(new Error("market down"));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Market" }));
    await waitFor(() => { expect(alerts).toEqual(["market down"]); });
    expect(screen.queryByRole("list")).toBeNull();
  });
});
