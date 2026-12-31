import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Ship } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { fleetService } from "../../api/fleetService";
import { marketService } from "../../api/marketService";
import { navigationService, type Market, type Shipyard, type SystemWaypointsResponse } from "../../api/navigationService";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { resetPanelHidden, writePanelHidden } from "./panelHidden";
import { resetStartDecision } from "./startDecision";
import { OverviewSection } from "./OverviewSection";
import { fleetEarnings } from "../../testing/earnings";

/**
 * meta#401: mounting Overview and picking a place costs no request it did not cost before, signed in. The set is written
 * out (service call and arguments); a pick of a market-only, a yard-only, a both and an uncharted place adds nothing; the
 * Market row sends the one stored market read, a good the system's stored markets once, the Shipyard row the one yard read.
 */

const SYSTEM = "X1-A";
const MARKET = "X1-A-M1";
const YARD = "X1-A-Y1";
const BOTH = "X1-A-B1";
const BOTH_2 = "X1-A-B2";
const UNCHARTED = "X1-A-U1";
const wp = (symbol: string, x: number, traits: string[]) => ({ symbol, type: "PLANET", x, y: 0, traits: traits.map((t) => ({ symbol: t })) });
const waypoints = {
  data: [
    wp(MARKET, 0, ["MARKETPLACE"]),
    wp(YARD, 40, ["SHIPYARD"]),
    wp(BOTH, 80, ["MARKETPLACE", "SHIPYARD"]),
    wp(BOTH_2, 120, ["MARKETPLACE", "SHIPYARD"]),
    wp(UNCHARTED, 160, ["UNCHARTED"]),
  ],
} as unknown as SystemWaypointsResponse;
const ship = { symbol: "S-1", registration: { role: "COMMAND" }, nav: { systemSymbol: SYSTEM, waypointSymbol: BOTH, status: "DOCKED", flightMode: "CRUISE" }, frame: { symbol: "FRAME_FRIGATE", name: "Frigate" }, fuel: { current: 5, capacity: 10 }, cargo: { units: 0, capacity: 10, inventory: [] } } as unknown as Ship;
const operator: Operator = { isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("tok"), can: () => true };

const SERVICES = { agentService, automationService, fleetService, marketService, navigationService };
let calls: string[];
const record = (name: string, args: unknown[]) => { calls.push(`${name}(${JSON.stringify(args)})`); };

beforeEach(() => {
  resetPanelHidden();
  resetStartDecision();
  installMapSize();
  calls = [];
  for (const [serviceName, service] of Object.entries(SERVICES)) {
    for (const key of Object.keys(service) as (keyof typeof service)[]) {
      if (typeof service[key] !== "function") continue;
      vi.spyOn(service as Record<string, (...a: unknown[]) => unknown>, key).mockImplementation((...args: unknown[]) => {
        record(`${serviceName}.${String(key)}`, args);
        return Promise.resolve([]);
      });
    }
  }
  vi.spyOn(agentService, "getShips").mockImplementation(() => { record("agentService.getShips", []); return Promise.resolve([ship]); });
  vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation((...a: unknown[]) => { record("navigationService.getSystemWaypoints", a); return Promise.resolve(waypoints); });
  vi.spyOn(navigationService, "getSystems").mockImplementation(() => { record("navigationService.getSystems", []); return Promise.resolve({ data: [{ symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: [] }] } as never); });
  vi.spyOn(navigationService, "getMarket").mockImplementation((...a: unknown[]) => {
    record("navigationService.getMarket", a);
    return Promise.resolve({ tradeGoods: [{ symbol: "FOOD", purchasePrice: 5, sellPrice: 4 }] } as unknown as Market);
  });
  vi.spyOn(navigationService, "getShipyard").mockImplementation((...a: unknown[]) => {
    record("navigationService.getShipyard", a);
    return Promise.resolve({ shipTypes: [{ type: "SHIP_MINING_DRONE" }], ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }] } as unknown as Shipyard);
  });
  vi.spyOn(marketService, "getSystemMarkets").mockImplementation((...a: unknown[]) => {
    record("marketService.getSystemMarkets", a);
    return Promise.resolve({ systemSymbol: SYSTEM, markets: [] });
  });
  vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([[true, 0]]));
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  uninstallMapSize();
});

const settle = async () => { for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 20))); };
const sorted = () => [...new Set(calls)].sort();
const placeReads = () => sorted().filter((c) => /getMarket|getShipyard|getSystemMarkets/.test(c));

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
  await screen.findByRole("button", { name: `${MARKET} · PLANET` });
  await settle();
}
const pick = async (symbol: string) => { fireEvent.click(screen.getByRole("button", { name: `${symbol} · PLANET` })); await settle(); };
const row = (name: string) => within(screen.getByRole("list", { name: "Place tools" })).getByRole<HTMLButtonElement>("button", { name: new RegExp(`^${name}`) });

describe("Overview's request set (meta#401)", () => {
  it("mounting sends the written-out set, signed in, and no market or yard read", async () => {
    await mount();
    expect(sorted()).toEqual([
      "agentService.getAgent([])",
      "agentService.getShips([])",
      'automationService.getConstructionProject(["X1-A"])',
      "automationService.getShipTasks([])",
      "automationService.getStatus([])",
      'navigationService.getSystemWaypoints(["X1-A","tok"])',
      "navigationService.getSystems([])",
    ]);
    expect(placeReads()).toEqual([]);
  });

  it.each([MARKET, YARD, BOTH, UNCHARTED])("picking %s adds no request", async (symbol) => {
    await mount();
    const mounted = sorted();
    await pick(symbol);
    expect(sorted()).toEqual(mounted);
  });

  it("picking with the panel folded adds no request either, and opens the panel", async () => {
    writePanelHidden(true);
    await mount();
    const mounted = sorted();
    await pick(BOTH);
    expect(sorted()).toEqual(mounted);
    expect(screen.getByRole("complementary")).toBeTruthy();
  });

  it("the Market row sends one stored market read of that place, no token, and the first picked good the one read of the system", async () => {
    await mount();
    const mounted = sorted();
    await pick(BOTH);
    fireEvent.click(row("Market"));
    await settle();
    expect(placeReads()).toEqual([`navigationService.getMarket(["${BOTH}"])`]);
    expect(sorted().filter((c) => !mounted.includes(c))).toEqual([`navigationService.getMarket(["${BOTH}"])`]);
    fireEvent.click(await screen.findByRole("button", { name: /^Food/ }));
    await settle();
    expect(placeReads()).toEqual([`marketService.getSystemMarkets(["${SYSTEM}"])`, `navigationService.getMarket(["${BOTH}"])`]);
  });

  it("another place and its good, minutes later, read nothing more of the system", async () => {
    await mount();
    const good = async (place: string) => {
      await pick(place);
      fireEvent.click(row("Market"));
      await settle();
      fireEvent.click(await screen.findByRole("button", { name: /^Food/ }));
      await settle();
    };
    await good(BOTH);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 4 * 60_000);
    await good(BOTH_2);
    await good(MARKET);
    expect(calls.filter((c) => c.startsWith("marketService.getSystemMarkets"))).toHaveLength(1);
  });

  it("the Shipyard row sends the one yard read, and only then", async () => {
    await mount();
    await pick(YARD);
    expect(placeReads()).toEqual([]);
    fireEvent.click(row("Shipyard"));
    await settle();
    expect(placeReads()).toEqual([`navigationService.getShipyard(["${YARD}","tok"])`]);
    fireEvent.click(row("Map"));
    fireEvent.click(row("Shipyard"));
    await settle();
    expect(placeReads()).toEqual([`navigationService.getShipyard(["${YARD}","tok"])`]);
  });

  it("an uncharted place has two dim rows, and pressing them sends nothing", async () => {
    await mount();
    await pick(UNCHARTED);
    expect(row("Market").disabled && row("Shipyard").disabled).toBe(true);
    fireEvent.click(row("Market"));
    fireEvent.click(row("Shipyard"));
    await settle();
    expect(placeReads()).toEqual([]);
  });

  it("pick A, open Market, pick B: B's market is never read", async () => {
    await mount();
    await pick(BOTH);
    fireEvent.click(row("Market"));
    await settle();
    await pick(BOTH_2);
    await settle();
    expect(calls.filter((c) => c.includes(BOTH_2))).toEqual([]);
    expect(row("Map").getAttribute("aria-pressed")).toBe("true");
    // Back to A: it starts on Map again, and sends nothing new.
    const before = calls.length;
    await pick(BOTH);
    expect(calls.length).toBe(before);
    expect(row("Map").getAttribute("aria-pressed")).toBe("true");
  });
});
