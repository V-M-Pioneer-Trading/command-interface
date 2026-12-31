import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Ship } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { marketService, type Market } from "../../api/marketService";
import { ApiError, NotStoredError } from "../../api/client";
import { navigationService, type SystemWaypointsResponse } from "../../api/navigationService";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { resetPanelHidden, writePanelHidden } from "./panelHidden";
import { resetStartDecision } from "./startDecision";
import { OverviewSection } from "./OverviewSection";
import { fleetEarnings } from "../../testing/earnings";
import { goodSprites } from "../../testing/sprites";

// meta#401: the panel of a picked place (tags, three rows), what each row puts in the middle, and the Market tool's card.

const SYSTEM = "X1-A";
const M1 = "X1-A-M1"; // market only
const M2 = "X1-A-M2"; // market only, another market
const Y1 = "X1-A-Y1"; // yard only
const U1 = "X1-A-U1"; // uncharted
const N1 = "X1-A-N1"; // nothing
const wp = (symbol: string, x: number, traits: string[]) => ({ symbol, type: "PLANET", x, y: 0, traits: traits.map((t) => ({ symbol: t })) });
const waypoints = {
  data: [wp(M1, 0, ["MARKETPLACE"]), wp(M2, 40, ["MARKETPLACE"]), wp(Y1, 80, ["SHIPYARD"]), wp(U1, 120, ["UNCHARTED"]), wp(N1, 160, [])],
} as unknown as SystemWaypointsResponse;
const ship = (symbol: string, status: string, at: string, inventory: { symbol: string; units: number }[] = []) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: SYSTEM,
      waypointSymbol: at,
      status,
      flightMode: "CRUISE",
      route: { origin: { symbol: at }, destination: { symbol: at }, departureTime: "2099-01-01T00:00:00.000Z", arrival: "2099-01-01T00:05:00.000Z" },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    fuel: { current: 5, capacity: 10 },
    cargo: { units: 1, capacity: 10, inventory },
  }) as unknown as Ship;
const operator: Operator = { isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("tok"), can: () => true };
const food = (pay: number, get: number) => ({ tradeGoods: [{ symbol: "FOOD", purchasePrice: pay, sellPrice: get }], imports: [], exports: [], exchange: [] }) as unknown as Market;

const storedAt = (symbol: string, pay: number, get: number) =>
  ({ symbol, readAt: new Date().toISOString(), imports: [], exports: [], exchange: [], tradeGoods: [{ symbol: "FOOD", type: "EXCHANGE", tradeVolume: 10, purchasePrice: pay, sellPrice: get }] });
let stored: ReturnType<typeof storedAt>[];
let fleet: Ship[];
let markets: Record<string, Market | Error>;

beforeEach(() => {
  resetPanelHidden();
  resetStartDecision();
  installMapSize();
  fleet = [ship("S-1", "DOCKED", M1, [{ symbol: "FOOD", units: 3 }]), ship("S-2", "IN_ORBIT", M1, [{ symbol: "FOOD", units: 3 }]), ship("S-3", "DOCKED", Y1)];
  markets = { [M1]: food(5, 4) };
  stored = [storedAt(M1, 5, 4), storedAt(M2, 7, 6)];
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
  vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never);
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [{ symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: [] }] } as never);
  vi.spyOn(marketService, "getMarket").mockImplementation((symbol: string) => {
    const m = markets[symbol];
    return m === undefined ? Promise.reject(new NotStoredError(401)) : m instanceof Error ? Promise.reject(m) : Promise.resolve(m);
  });
  vi.spyOn(navigationService, "getShipyard").mockResolvedValue({ shipTypes: [{ type: "SHIP_MINING_DRONE" }], ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }] });
  vi.spyOn(marketService, "getSystemMarkets").mockImplementation(() => Promise.resolve({ systemSymbol: SYSTEM, markets: stored }));
  vi.spyOn(automationService, "getKnobs").mockResolvedValue([]);
  vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
  vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([[true, 0]]));
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  uninstallMapSize();
});

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
          <OverviewSection system={SYSTEM} />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: `${M1} · PLANET` });
}
const panel = () => within(screen.getByRole("complementary"));
const pick = (symbol: string) => { fireEvent.click(screen.getByRole("button", { name: `${symbol} · PLANET` })); };
const row = (name: string) => panel().getByRole<HTMLButtonElement>("button", { name: new RegExp(`^${name}`) });
const chosen = () => panel().getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true" && b.className.includes("lcars-place__tool")).map((b) => b.querySelector(".lcars-place__tool-name")?.textContent);
const tools = () => screen.queryByRole("region", { name: /Market|Shipyard/ });

describe("the panel of a picked place", () => {
  it("shows the tags, the line of what we know, our ships here and the three rows", async () => {
    await mount();
    pick(M1);
    const tags = within(panel().getByRole("list", { name: "Tags" }));
    expect(tags.getByText("Market")).toBeTruthy();
    expect(tags.queryByText("No market")).toBeNull();
    expect(panel().getAllByText("Prices not read yet")).toHaveLength(2); // the line and the row
    expect(chosen()).toEqual(["Map"]);
    expect(panel().getByRole("link", { name: "S-1" }).getAttribute("href")).toBe("#/ship/S-1");
    expect(panel().getByRole("button", { name: /^Send a ship here|S-1/ })).toBeTruthy();
  });

  it("says a market was never read for a place without a stored market, and an uncharted place is not known", async () => {
    await mount();
    pick(U1);
    expect(row("Market").title).toBe("Not charted: not known");
    expect(row("Shipyard").title).toBe("Not charted: not known");
    expect(panel().queryByText("No market")).toBeNull();
    pick(N1);
    expect(row("Market").title).toBe("No market here");
    expect(row("Shipyard").title).toBe("No shipyard here");
  });

  it("a dim row does nothing, a row chooses the middle and a new pick starts on Map again", async () => {
    await mount();
    pick(N1);
    fireEvent.click(row("Market"));
    expect(tools()).toBeNull();
    pick(M1);
    fireEvent.click(row("Market"));
    expect(await screen.findByRole("region", { name: "Market" })).toBeTruthy();
    expect(chosen()).toEqual(["Market"]);
    fireEvent.click(row("Map"));
    expect(tools()?.hasAttribute("hidden") ?? true).toBe(true);
    fireEvent.click(row("Market"));
    pick(M2);
    expect(chosen()).toEqual(["Map"]);
    expect(screen.queryByRole("region", { name: "Market" })).toBeNull();
    expect(marketService.getMarket).not.toHaveBeenCalledWith(M2);
  });

  it("leaves the canvas laid out under the tool (it is a layer, never hidden)", async () => {
    await mount();
    pick(M1);
    fireEvent.click(row("Market"));
    const svg = document.querySelector("svg.lcars-system-map__svg");
    expect(svg).not.toBeNull();
    expect(svg?.closest("[hidden]")).toBeNull();
  });

  it("with the panel folded a pick opens it, with the tools (meta#587)", async () => {
    writePanelHidden(true);
    await mount();
    pick(M1);
    expect(screen.getByRole("complementary")).toBeTruthy();
    expect(row("Market")).toBeTruthy();
    expect(screen.queryByRole("status", { name: `Place ${M1}` })).toBeNull();
  });

  it("Send a ship here makes the middle the map", async () => {
    await mount();
    pick(M2);
    fireEvent.click(row("Market"));
    await screen.findByRole("region", { name: "Market" });
    fireEvent.click(await panel().findByRole("button", { name: /^S-3/ }));
    expect(screen.queryByRole("region", { name: "Market" })).toBeNull();
  });

  it("keeps Fit › for a ship at a place with a shipyard and opens the ship from its row", async () => {
    await mount();
    pick(Y1);
    expect(panel().getByRole("link", { name: "Fit ›" }).getAttribute("href")).toBe("#/ship/S-3/parts");
    expect(panel().getByRole("link", { name: "S-3" }).getAttribute("href")).toBe("#/ship/S-3");
  });
});

describe("the Market tool", () => {
  const open = async (symbol: string) => {
    await mount();
    pick(symbol);
    fireEvent.click(row("Market"));
    return screen.findByRole("region", { name: "Market" });
  };

  it("lists the goods with what a market sells and buys at, in a list as wide as its content", async () => {
    const region = await open(M1);
    const good = await within(region).findByRole("button", { name: /^Food/ });
    expect(good.textContent).toBe("Food54");
    expect(goodSprites(good)).toEqual(["good-FOOD 24"]);
    expect(region.querySelector(".lcars-place-tool__goods")).not.toBeNull();
    expect(within(region).queryByRole("region", { name: /card/ })).toBeNull();
  });

  it("the card of a picked good has both prices, the other markets we have stored, and a link to a docked ship's cargo", async () => {
    const region = await open(M1);
    fireEvent.click(await within(region).findByRole("button", { name: /^Food/ }));
    const card = within(await within(region).findByRole("region", { name: "Food card" }));
    expect(card.getByText("Sells at 5")).toBeTruthy();
    expect(goodSprites(card.getByRole("heading"))).toEqual(["good-FOOD 48"]);
    expect(card.getByText("Buys at 4")).toBeTruthy();
    expect((await card.findByRole("list", { name: "Elsewhere" })).textContent).toBe(`${M2} sells at 7cr · buys at 6cr · read under 1 min ago`);
    // Both directions are named: no ship is picked here. M2 pays 6 for a ship's goods against 4 here; here sells for less than M2.
    expect(card.getByText(`Where to go to sell: ${M2} buys at 6cr · 40 units from here`)).toBeTruthy();
    expect(card.getByText("Where to go to buy: here, at 5cr. No other stored market sells it for less.")).toBeTruthy();
    // S-1 is docked here with the good; S-2 is in orbit, S-3 is elsewhere.
    expect(card.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["#/ship/S-1/cargo"]);
  });

  // The card's read and the system's kept list are both market-service's, but read at different times (meta#480).
  it("a priced card never says that no market of the system has stored prices, when the system list is behind", async () => {
    stored = [];
    const region = await open(M1);
    fireEvent.click(await within(region).findByRole("button", { name: /^Food/ }));
    const card = within(await within(region).findByRole("region", { name: "Food card" }));
    expect(await card.findByText("Elsewhere: no other market with a stored price trades it.")).toBeTruthy();
    expect(card.queryByText(/has stored prices/)).toBeNull();
  });

  it("says a market that was never read, and states no price", async () => {
    markets = {};
    const region = await open(M1);
    expect(await within(region).findByText(/never read/)).toBeTruthy();
    expect(panel().getAllByText("No stored prices")).toHaveLength(2);
  });

  it("a market that was never read can be asked again: one more read per press, and it shows its goods once stored", async () => {
    markets = {};
    const region = await open(M1);
    expect(await within(region).findByText(/never read/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 100));
    expect(marketService.getMarket).toHaveBeenCalledTimes(1);
    markets = { [M1]: food(5, 4) };
    fireEvent.click(within(region).getByRole("button", { name: "Read again" }));
    await waitFor(() => { expect(marketService.getMarket).toHaveBeenCalledTimes(2); });
    expect(await within(region).findByRole("button", { name: /^Food/ })).toBeTruthy();
  });

  it("lists goods with no prices and says prices need a ship docked here", async () => {
    markets = { [M1]: { tradeGoods: [], imports: [{ symbol: "FOOD" }], exports: [], exchange: [] } as unknown as Market };
    const region = await open(M1);
    fireEvent.click(await within(region).findByRole("button", { name: /^Food/ }));
    expect(within(region).getAllByText(/need a ship docked here/).length).toBeGreaterThan(0);
    expect(within(region).queryByText(/Sells at \d/)).toBeNull();
  });

  it("a failed read shows its message and Read again sends one read per press, never an automatic one", async () => {
    markets = { [M1]: new ApiError(500, "market down") };
    const region = await open(M1);
    const message = await within(region).findByText("market down");
    expect(message.closest(".lcars-query-state--error")).not.toBeNull();
    await new Promise((r) => setTimeout(r, 100));
    expect(marketService.getMarket).toHaveBeenCalledTimes(1);
    markets = { [M1]: food(5, 4) };
    fireEvent.click(within(region).getByRole("button", { name: "Read again" }));
    await waitFor(() => { expect(marketService.getMarket).toHaveBeenCalledTimes(2); });
    expect(await within(region).findByRole("button", { name: /^Food/ })).toBeTruthy();
  });

  it("the Market row says what is stored once the market was read", async () => {
    const region = await open(M1);
    await within(region).findByRole("button", { name: /^Food/ });
    expect(row("Market").textContent).toContain("1 good · stored prices");
  });
});
