import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentService, type Ship } from "../../api/agentService";
import { ApiError } from "../../api/client";
import { automationService } from "../../api/automationService";
import { navigationService, type Market, type Shipyard, type Waypoint } from "../../api/navigationService";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { queryKeys } from "../../hooks/queryKeys";
import { shipHref } from "../../routing/route";
import { RESERVE_FLOOR_KNOB } from "../autopilot/knobCatalogue";
import { WaypointPanel } from "./WaypointPanel";

// The waypoint panel's tabs: which tab row a waypoint gets, when the yard is read, what survives a toggle or a pick,
// and the "Fit ›" links. The buy-ship pins themselves are in shipyard/ShipyardTab.test.tsx.

const SYSTEM = "X1-A";
const MARKET_ONLY = "X1-A-M1";
const BOTH = "X1-A-B1";
const BOTH_2 = "X1-A-B2";
const YARD_ONLY = "X1-A-Y1";
const YARD_ONLY_2 = "X1-A-Y2";
const NEITHER = "X1-A-N1";

const wp = (symbol: string, traits: string[]): Waypoint =>
  ({ symbol, type: "ORBITAL_STATION", x: 0, y: 0, traits: traits.map((t) => ({ symbol: t })) }) as Waypoint;
const waypoints = [
  wp(MARKET_ONLY, ["MARKETPLACE"]),
  wp(BOTH, ["MARKETPLACE", "SHIPYARD"]),
  wp(BOTH_2, ["MARKETPLACE", "SHIPYARD"]),
  wp(YARD_ONLY, ["SHIPYARD"]),
  wp(YARD_ONLY_2, ["SHIPYARD"]),
  wp(NEITHER, []),
];
const ship = (symbol: string, waypointSymbol: string, status: string): Ship =>
  ({ symbol, nav: { waypointSymbol, status, systemSymbol: SYSTEM } }) as unknown as Ship;

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
};
const yard = {
  shipTypes: [{ type: "SHIP_MINING_DRONE" }],
  ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }],
} as unknown as Shipyard;

let client: QueryClient;
let fleet: Ship[];
let credits: number;

const tree = (symbol: string) => (
  <QueryClientProvider client={client}>
    <OperatorContext.Provider value={operator}>
      <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
        <WaypointPanel
          systemSymbol={SYSTEM}
          waypoint={waypoints.find((w) => w.symbol === symbol) ?? wp(symbol, [])}
          waypoints={waypoints}
          ships={{ data: fleet }}
          onPickWaypoint={() => undefined}
          onSend={() => undefined}
          onDeselect={() => undefined}
        />
      </AlertContext.Provider>
    </OperatorContext.Provider>
  </QueryClientProvider>
);
const mount = (symbol: string) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  return render(tree(symbol));
};
const tab = (name: string) => screen.getByRole("tab", { name });
const buy = () => screen.getByRole<HTMLButtonElement>("button", { name: "Buy" });

beforeEach(() => {
  fleet = [];
  credits = 5000;
  vi.spyOn(navigationService, "getShipyard").mockResolvedValue(yard);
  vi.spyOn(navigationService, "getMarket").mockResolvedValue({ tradeGoods: [{ symbol: "FOOD", purchasePrice: 2, sellPrice: 1 }] } as unknown as Market);
  vi.spyOn(agentService, "getAgent").mockImplementation(() => Promise.resolve({ credits } as never));
  vi.spyOn(agentService, "getShips").mockResolvedValue([]);
  vi.spyOn(agentService, "purchaseShip").mockResolvedValue({} as never);
  vi.spyOn(automationService, "getKnobs").mockResolvedValue([
    { name: RESERVE_FLOOR_KNOB, class: "policy", value: 0, default: 0, min: 0, max: 1e6, description: "" },
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("WaypointPanel, the tab row", () => {
  it("has no row for a market alone (today's panel) and for neither", () => {
    mount(MARKET_ONLY);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("button", { name: "Market" })).toBeTruthy();
    cleanup();
    mount(NEITHER);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button", { name: "Market" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Mining drone|Buy/ })).toBeNull();
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
  });

  it("shows the yard directly, with no row, for a shipyard alone, and reads it on the pick", async () => {
    mount(YARD_ONLY);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(await screen.findByRole("button", { name: /Mining drone/ })).toBeTruthy();
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(1);
  });

  it("gives both a row with Market first and selected, and exactly one button named Market", () => {
    mount(BOTH);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Market", "Shipyard"]);
    expect(tab("Market").getAttribute("aria-selected")).toBe("true");
    expect(tab("Shipyard").getAttribute("aria-selected")).toBe("false");
    expect(screen.getAllByRole("button", { name: "Market" })).toHaveLength(1);
    fireEvent.click(tab("Shipyard"));
    expect(tab("Shipyard").getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("button", { name: "Market" })).toBeNull(); // its body is hidden, not unmounted
  });
});

describe("WaypointPanel, when the yard is read", () => {
  it("reads nothing for a both-traits waypoint until the Shipyard tab opens, then once through Market, Shipyard, Market, Shipyard", async () => {
    mount(BOTH);
    await act(async () => { await Promise.resolve(); });
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
    fireEvent.click(tab("Shipyard"));
    expect(await screen.findByRole("button", { name: /Mining drone/ })).toBeTruthy();
    fireEvent.click(tab("Market"));
    fireEvent.click(tab("Shipyard"));
    fireEvent.click(tab("Market"));
    fireEvent.click(tab("Shipyard"));
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(1);
  });

  it("asks the game once and its single retry for a failing read, however often the tabs toggle", async () => {
    vi.mocked(navigationService.getShipyard).mockRejectedValue(new ApiError(500, "yard down"));
    mount(BOTH);
    fireEvent.click(tab("Shipyard"));
    await screen.findByText("yard down", undefined, { timeout: 4000 });
    fireEvent.click(tab("Market"));
    fireEvent.click(tab("Shipyard"));
    fireEvent.click(tab("Market"));
    fireEvent.click(tab("Shipyard"));
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(2);
  });

  it("keeps the loaded market, the chosen type and an open Confirm through a toggle", async () => {
    mount(BOTH);
    fireEvent.click(screen.getByRole("button", { name: "Market" }));
    expect(await screen.findByText("FOOD — sell 1 / buy 2")).toBeTruthy();
    fireEvent.click(tab("Shipyard"));
    await screen.findByRole("button", { name: /Mining drone/ });
    await waitFor(() => { expect(buy().disabled).toBe(false); });
    fireEvent.click(buy());
    expect(screen.getByRole("button", { name: "Confirm (3000cr)" })).toBeTruthy();
    fireEvent.click(tab("Market"));
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull(); // hidden
    expect(screen.getByText("FOOD — sell 1 / buy 2")).toBeTruthy();
    fireEvent.click(tab("Shipyard"));
    expect(screen.getByRole("button", { name: "Confirm (3000cr)" })).toBeTruthy();
    expect(navigationService.getMarket).toHaveBeenCalledTimes(1);
  });

  it("drops the tab, the market and an open Confirm when another waypoint is picked", async () => {
    const view = mount(BOTH);
    fireEvent.click(screen.getByRole("button", { name: "Market" }));
    await screen.findByText("FOOD — sell 1 / buy 2");
    fireEvent.click(tab("Shipyard"));
    await screen.findByRole("button", { name: /Mining drone/ });
    view.rerender(tree(BOTH_2));
    expect(tab("Market").getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("FOOD — sell 1 / buy 2")).toBeNull();
    expect(screen.queryByRole("button", { name: /Mining drone/ })).toBeNull();
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(1);
  });
});

describe("WaypointPanel, a purchase outlives the panel's pick", () => {
  const held = () => {
    let release: () => void = () => undefined;
    const promise = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(agentService.purchaseShip).mockImplementation(async () => { await promise; return {} as never; });
    return { promise, release: () => { release(); } };
  };
  const startPurchase = async () => {
    await screen.findByRole("button", { name: /Mining drone/ });
    await waitFor(() => { expect(buy().disabled).toBe(false); });
    fireEvent.click(buy());
    fireEvent.click(screen.getByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledTimes(1); });
  };

  it("picking another waypoint mid-purchase: the other Buy waits, the agent is read again, and the bought yard is read anew on return", async () => {
    const { promise, release } = held();
    const view = mount(YARD_ONLY);
    await startPurchase();
    const agentReads = vi.mocked(agentService.getAgent).mock.calls.length;
    const yardReads = vi.mocked(navigationService.getShipyard).mock.calls.length;

    view.rerender(tree(YARD_ONLY_2));
    await screen.findByRole("button", { name: /Mining drone/ });
    await waitFor(() => { expect(buy().title).toBe("A purchase is under way"); });
    expect(buy().disabled).toBe(true);

    await act(async () => { release(); await promise; });
    await waitFor(() => { expect(vi.mocked(agentService.getAgent).mock.calls.length).toBeGreaterThan(agentReads); });
    await waitFor(() => { expect(buy().disabled).toBe(false); });

    view.rerender(tree(YARD_ONLY));
    await waitFor(() => { expect(vi.mocked(navigationService.getShipyard).mock.calls.length).toBeGreaterThan(yardReads); });
  });

  it("hiding the panel mid-purchase still settles the purchase and invalidates the agent, the ships and the yard", async () => {
    const { promise, release } = held();
    const view = mount(YARD_ONLY);
    await startPurchase();
    view.unmount();
    release();
    await act(async () => { await promise; });
    // Nothing observes them any more, so they are marked stale and read again on the next mount.
    await waitFor(() => { expect(client.isMutating({ mutationKey: ["purchaseShip"] })).toBe(0); });
    for (const key of [queryKeys.agent(), queryKeys.ships(), queryKeys.shipyard(YARD_ONLY)]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });
});

describe("WaypointPanel, Ships here and Fit ›", () => {
  it("links each ship docked or in orbit at a shipyard to its Systems tab, and never one in transit", () => {
    fleet = [ship("S-1", BOTH, "DOCKED"), ship("S-2", BOTH, "IN_ORBIT"), ship("S-3", BOTH, "IN_TRANSIT"), ship("S-4", MARKET_ONLY, "DOCKED")];
    mount(BOTH);
    const links = screen.getAllByRole("link", { name: "Fit ›" });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([shipHref("S-1", "systems"), shipHref("S-2", "systems")]);
    expect(links[0]?.getAttribute("href")).toBe("#/ship/S-1/systems");
  });

  it("shows no Fit link at a waypoint without the trait", () => {
    fleet = [ship("S-1", MARKET_ONLY, "DOCKED")];
    mount(MARKET_ONLY);
    expect(screen.getAllByText("S-1").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /Fit/ })).toBeNull();
  });
});
