import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AlertContext } from "../../context/AlertContext";
import { NotStoredError } from "../../api/client";
import { navigationService, type Market, type Waypoint } from "../../api/navigationService";
import { shipyardHref } from "../../routing/route";
import { WaypointTrade } from "./WaypointTrade";

// Pins the market list and the link to the Shipyard section on `WaypointTrade` itself, the part the System map's
// waypoint panel mounts. Buying a ship is not here any more: its pins are in shipyard/ShipyardSection.test.tsx.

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

  it("reads nothing until Market is clicked, offers the Market button and the Shipyard link only for the traits the waypoint has", () => {
    mount();
    expect(navigationService.getMarket).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Market" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Shipyard ›" }).getAttribute("href")).toBe(shipyardHref("X1-A-H1"));
    cleanup();

    mount({ ...yard, traits: [] });
    expect(screen.queryByRole("button", { name: "Market" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Shipyard/ })).toBeNull();
  });

  it("links a shipyard by its encoded symbol and offers no Market button when the waypoint has no market", () => {
    mount({ ...yard, symbol: "X1-A/H 1", traits: [{ symbol: "SHIPYARD" }] });
    expect(screen.getByRole("link", { name: "Shipyard ›" }).getAttribute("href")).toBe("#/shipyard/X1-A%2FH%201");
    expect(screen.queryByRole("button", { name: "Market" })).toBeNull();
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
