import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { shipEarnings } from "../../testing/earnings";
import { agentService, type Ship } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { NotStoredError } from "../../api/client";
import { marketService, type Market } from "../../api/marketService";
import { navigationService, type SystemWaypointsResponse } from "../../api/navigationService";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { readPanelHidden, resetPanelHidden, writePanelHidden } from "./panelHidden";
import { resetStartDecision } from "./startDecision";
import { SectionCell } from "../layout/SectionCell";
import { normalizeHash, systemHref, useRoute } from "../../routing/route";
import { fleetEarnings } from "../../testing/earnings";

// meta#405: a system link that names a ship, from the hash to the map (the seam meta#441 reuses).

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
const food = (pay: number, get: number) => ({ tradeGoods: [{ symbol: "FOOD", purchasePrice: pay, sellPrice: get }] }) as unknown as Market;

let fleet: Ship[];
let markets: Record<string, Market | Error>;

beforeEach(() => {
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  resetPanelHidden();
  resetStartDecision();
  installMapSize();
  fleet = [ship("S-1", "DOCKED", M1, [{ symbol: "FOOD", units: 3 }]), ship("S-2", "IN_ORBIT", M1, [{ symbol: "FOOD", units: 3 }]), ship("S-3", "DOCKED", Y1)];
  markets = { [M1]: food(5, 4), [M2]: food(7, 6) };
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
  vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never);
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [{ symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: [] }] } as never);
  vi.spyOn(marketService, "getMarket").mockImplementation((symbol: string) => {
    const m = markets[symbol];
    return m === undefined ? Promise.reject(new NotStoredError(401)) : m instanceof Error ? Promise.reject(m) : Promise.resolve(m);
  });
  vi.spyOn(navigationService, "getShipyard").mockResolvedValue({ shipTypes: [{ type: "SHIP_MINING_DRONE" }], ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }] });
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

function Page() {
  return <SectionCell route={useRoute()} />;
}

function mount(hash: string) {
  window.location.hash = hash;
  normalizeHash();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
          <Page />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
}
const onMap = () => screen.findByRole("button", { name: `${M1} · PLANET` });
const picked = (symbol: string) => screen.queryByRole("heading", { name: symbol });

describe("a system link that names a ship (meta#405)", () => {
  it("opens the map with that ship picked, its panel showing, and takes the ship out of the hash", async () => {
    mount(systemHref(SYSTEM, "S-2"));
    await onMap();
    await waitFor(() => { expect(picked("S-2")).toBeTruthy(); });
    expect(window.location.hash).toBe(`#/system/${SYSTEM}`);
  });

  it("unfolds a folded panel, also for a ship in transit", async () => {
    fleet = [ship("S-1", "IN_TRANSIT", M1)];
    writePanelHidden(true);
    mount(systemHref(SYSTEM, "S-1"));
    await onMap();
    await waitFor(() => { expect(picked("S-1")).toBeTruthy(); });
    expect(screen.getByRole("complementary")).toBeTruthy();
    expect(readPanelHidden()).toBe(false);
  });

  it("picks nothing for a ship that is not in that system", async () => {
    mount(systemHref(SYSTEM, "S-9"));
    await onMap();
    await waitFor(() => { expect(window.location.hash).toBe(`#/system/${SYSTEM}`); });
    expect(screen.getByRole("heading", { name: "Activity" })).toBeTruthy();
    expect(picked("S-9")).toBeNull();
  });

  it("is one history entry, so Back returns to Fleet", async () => {
    mount("#/fleet");
    await screen.findByRole("table");
    window.location.hash = systemHref(SYSTEM, "S-2");
    await onMap();
    await waitFor(() => { expect(window.location.hash).toBe(`#/system/${SYSTEM}`); });
    window.history.back();
    await waitFor(() => { expect(window.location.hash).toBe("#/fleet"); });
  });

  it("does not come back with Back after leaving: no pick again, and the fold is kept", async () => {
    mount(systemHref(SYSTEM, "S-2"));
    await onMap();
    await waitFor(() => { expect(picked("S-2")).toBeTruthy(); });
    writePanelHidden(true);
    window.location.hash = "#/fleet";
    await screen.findByRole("table");
    window.history.back();
    await onMap();
    expect(window.location.hash).toBe(`#/system/${SYSTEM}`);
    expect(picked("S-2")).toBeNull();
    expect(readPanelHidden()).toBe(true);
    expect(screen.queryByRole("complementary")).toBeNull();
  });
});
