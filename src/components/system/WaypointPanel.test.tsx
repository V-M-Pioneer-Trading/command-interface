import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentService, type Ship } from "../../api/agentService";
import { ApiError } from "../../api/client";
import { automationService } from "../../api/automationService";
import { marketService, type Market } from "../../api/marketService";
import { navigationService, type Shipyard, type Waypoint } from "../../api/navigationService";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { queryKeys } from "../../hooks/queryKeys";
import { shipHref } from "../../routing/route";
import { RESERVE_FLOOR_KNOB } from "../autopilot/knobCatalogue";
import { PlaceHarness } from "../../testing/PlaceHarness";

// The waypoint panel's rows (Map, Market, Shipyard) with the tool layer they choose: which rows a waypoint gets, when the
// market and the yard are read, what survives a switch or a pick, and the "Fit ›" links. The buy-ship pins themselves are in shipyard/ShipyardTab.test.tsx.

const SYSTEM = "X1-A";
const MARKET_ONLY = "X1-A-M1";
const BOTH = "X1-A-B1";
const BOTH_2 = "X1-A-B2";
const YARD_ONLY = "X1-A-Y1";
const YARD_ONLY_2 = "X1-A-Y2";
const NEITHER = "X1-A-N1";

const wp = (symbol: string, traits: string[]): Waypoint =>
  ({ symbol, type: "ORBITAL_STATION", x: 0, y: 0, traits: traits.map((t) => ({ symbol: t })) });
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
        <PlaceHarness
          key={symbol}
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
const row = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name: new RegExp(`^${name}`) });
const buy = () => screen.getByRole<HTMLButtonElement>("button", { name: "Buy" });

beforeEach(() => {
  fleet = [];
  credits = 5000;
  vi.spyOn(navigationService, "getShipyard").mockResolvedValue(yard);
  vi.spyOn(marketService, "getMarket").mockResolvedValue({ tradeGoods: [{ symbol: "FOOD", purchasePrice: 2, sellPrice: 1 }] } as unknown as Market);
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

describe("WaypointPanel, the rows", () => {
  it("gives every place Map, Market and Shipyard, dim with its reason when the place lacks the tool, and reads nothing on the pick", async () => {
    mount(MARKET_ONLY);
    expect(row("Market").disabled).toBe(false);
    expect(row("Shipyard").disabled).toBe(true);
    expect(row("Shipyard").title).toBe("No shipyard here");
    cleanup();
    mount(YARD_ONLY);
    expect(row("Market").disabled).toBe(true);
    expect(row("Market").title).toBe("No market here");
    cleanup();
    mount(NEITHER);
    expect(row("Market").disabled && row("Shipyard").disabled).toBe(true);
    await act(async () => { await Promise.resolve(); });
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
    expect(marketService.getMarket).not.toHaveBeenCalled();
  });

  it("a dim row does nothing when pressed", async () => {
    mount(NEITHER);
    fireEvent.click(row("Market"));
    fireEvent.click(row("Shipyard"));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole("region")).toBeNull();
    expect(marketService.getMarket).not.toHaveBeenCalled();
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
  });

  it("starts on Map with the Map row chosen, and chooses the pressed row", () => {
    mount(BOTH);
    expect(row("Map").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(row("Market"));
    expect(row("Market").getAttribute("aria-pressed")).toBe("true");
    expect(row("Map").getAttribute("aria-pressed")).toBe("false");
  });
});

describe("WaypointPanel, when the market and the yard are read", () => {
  it("reads the market once on the Market row, not on the pick", async () => {
    mount(BOTH);
    await act(async () => { await Promise.resolve(); });
    expect(marketService.getMarket).not.toHaveBeenCalled();
    fireEvent.click(row("Market"));
    expect(await screen.findByText("Food")).toBeTruthy();
    expect(marketService.getMarket).toHaveBeenCalledTimes(1);
    expect(marketService.getMarket).toHaveBeenCalledWith(BOTH);
  });

  it("reads nothing for a yard-only waypoint until the Shipyard row opens, then once through Shipyard, Map, Shipyard, Map", async () => {
    mount(YARD_ONLY);
    await act(async () => { await Promise.resolve(); });
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
    fireEvent.click(row("Shipyard"));
    expect(await screen.findByRole("button", { name: /Mining drone/ })).toBeTruthy();
    fireEvent.click(row("Map"));
    fireEvent.click(row("Shipyard"));
    fireEvent.click(row("Map"));
    fireEvent.click(row("Shipyard"));
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(1);
  });

  it("asks the game once and its single retry for a failing read, however often the rows toggle", async () => {
    vi.mocked(navigationService.getShipyard).mockRejectedValue(new ApiError(500, "yard down"));
    mount(BOTH);
    fireEvent.click(row("Shipyard"));
    await screen.findByText("yard down", undefined, { timeout: 4000 });
    fireEvent.click(row("Map"));
    fireEvent.click(row("Shipyard"));
    fireEvent.click(row("Market"));
    fireEvent.click(row("Shipyard"));
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(2);
  });

  it("keeps the chosen type and an open Confirm through a switch to Market and back, and reads the market once", async () => {
    vi.mocked(navigationService.getShipyard).mockResolvedValue({
      shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }],
      ships: [
        { type: "SHIP_MINING_DRONE", purchasePrice: 3000 },
        { type: "SHIP_PROBE", purchasePrice: 800 },
      ],
    });
    mount(BOTH);
    fireEvent.click(row("Market"));
    expect(await screen.findByText("Food")).toBeTruthy();
    fireEvent.click(row("Shipyard"));
    await screen.findByRole("button", { name: /Mining drone/ });
    fireEvent.click(screen.getByRole("button", { name: /Probe/ }));
    await waitFor(() => { expect(buy().disabled).toBe(false); });
    fireEvent.click(buy());
    const confirm = screen.getByRole("button", { name: "Confirm (800cr)" });
    const reads = () =>
      [agentService.getAgent, automationService.getKnobs, agentService.getShips, navigationService.getShipyard].map((f) => vi.mocked(f).mock.calls.length);
    const before = reads();
    fireEvent.click(row("Map"));
    fireEvent.click(row("Market"));
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull(); // hidden, not unmounted
    fireEvent.click(row("Shipyard"));
    // The same node: the tool was never remounted. A remount could also be silent in the call counts (cached reads), so both are pinned.
    expect(screen.getByRole("button", { name: "Confirm (800cr)" })).toBe(confirm);
    expect(screen.getByRole("button", { name: /Probe/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /Mining drone/ }).getAttribute("aria-pressed")).toBe("false");
    expect(reads()).toEqual(before);
    expect(marketService.getMarket).toHaveBeenCalledTimes(1);
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(1);
  });

  it("drops the tool and an open Confirm when another waypoint is picked, and never reads the new one", async () => {
    const view = mount(BOTH);
    fireEvent.click(row("Market"));
    await screen.findByText("Food");
    fireEvent.click(row("Shipyard"));
    await screen.findByRole("button", { name: /Mining drone/ });
    view.rerender(tree(BOTH_2));
    expect(row("Map").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /Mining drone/ })).toBeNull();
    expect(marketService.getMarket).not.toHaveBeenCalledWith(BOTH_2);
    expect(navigationService.getShipyard).not.toHaveBeenCalledWith(BOTH_2);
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
    fireEvent.click(row("Shipyard"));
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
    fireEvent.click(row("Shipyard"));
    await screen.findByRole("button", { name: /Mining drone/ });
    await waitFor(() => { expect(buy().title).toBe("A purchase is under way"); });
    expect(buy().disabled).toBe(true);

    await act(async () => { release(); await promise; });
    await waitFor(() => { expect(vi.mocked(agentService.getAgent).mock.calls.length).toBeGreaterThan(agentReads); });
    await waitFor(() => { expect(buy().disabled).toBe(false); });

    view.rerender(tree(YARD_ONLY));
    fireEvent.click(row("Shipyard"));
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
    expect(links.map((l) => l.getAttribute("href"))).toEqual([shipHref("S-1", "parts"), shipHref("S-2", "parts")]);
    expect(links[0]?.getAttribute("href")).toBe("#/ship/S-1/parts");
  });

  it("shows no Fit link at a waypoint without the trait", () => {
    fleet = [ship("S-1", MARKET_ONLY, "DOCKED")];
    mount(MARKET_ONLY);
    expect(screen.getAllByText("S-1").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /Fit/ })).toBeNull();
  });
});
