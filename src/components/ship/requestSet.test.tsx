import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Ship } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { fleetService } from "../../api/fleetService";
import { marketService } from "../../api/marketService";
import { navigationService, type Market, type SystemWaypointsResponse } from "../../api/navigationService";
import { parseHash } from "../../routing/route";
import { ShipSection } from "./ShipSection";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";

/**
 * Criterion 5 of meta#396: opening the Ship screen costs the requests it cost before the redesign, whichever tool the
 * hash opens. The set is written out here (service call and arguments, each once), and the same set must come from
 * every hash and for each of three ship states. Nothing is sent by an open that is a write.
 */

const WP = "X1-A-A1";
const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
};

const part = (symbol: string) => ({ symbol, name: `${symbol} name`, description: `${symbol} description` });
type Status = "DOCKED" | "IN_ORBIT" | "IN_TRANSIT";
const ship = (symbol: string, status: Status, waypoint: string, extra: Partial<Ship> = {}) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: "X1-A",
      waypointSymbol: waypoint,
      status,
      flightMode: "CRUISE",
      route: {
        origin: { symbol: WP },
        destination: { symbol: waypoint, type: "PLANET" },
        departureTime: "2099-01-01T00:00:00.000Z",
        arrival: "2099-01-01T01:00:00.000Z",
      },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate", moduleSlots: 4, mountingPoints: 2 },
    reactor: part("REACTOR"),
    engine: part("ENGINE"),
    modules: [{ ...part("CARGO"), capacity: 0, range: 0, requirements: { power: 0, crew: 0, slots: 2 } }],
    mounts: [part("MOUNT_LASER")],
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40, inventory: [{ symbol: "IRON_ORE", units: 5 }] },
    cooldown: { shipSymbol: symbol, totalSeconds: 0, remainingSeconds: 0, expiration: "" },
    ...extra,
  }) as unknown as Ship;

const OTHER_MARKET = "X1-A-M2";
const waypoints = {
  data: [
    { symbol: WP, type: "PLANET", x: 0, y: 0, traits: [{ symbol: "MARKETPLACE" }, { symbol: "SHIPYARD" }] },
    { symbol: "X1-A-B2", type: "JUMP_GATE", x: 3, y: 4, traits: [] },
    // A second market: what the Cargo tool's "elsewhere" line reads, after a pick and never on open.
    { symbol: OTHER_MARKET, type: "MOON", x: 5, y: 5, traits: [{ symbol: "MARKETPLACE" }] },
  ],
} as unknown as SystemWaypointsResponse;

const STATES: [string, Ship][] = [
  ["docked at a market with a shipyard", ship("S-1", "DOCKED", WP)],
  [
    "in orbit with a jump gate under it and a warp drive",
    ship("S-1", "IN_ORBIT", "X1-A-B2", { modules: [{ ...part("MODULE_WARP_DRIVE_I"), capacity: 0, range: 100, requirements: { power: 0, crew: 0, slots: 1 } }] as never }),
  ],
  ["in transit", ship("S-1", "IN_TRANSIT", "X1-A-B2")],
];
const HASHES = ["#/ship/S-1", "#/ship/S-1/work", "#/ship/S-1/market", "#/ship/S-1/cargo", "#/ship/S-1/systems"];

const SERVICES = { agentService, automationService, fleetService, marketService, navigationService };

let calls: string[];
beforeEach(() => {
  installMapSize();
  calls = [];
  for (const [serviceName, service] of Object.entries(SERVICES)) {
    for (const key of Object.keys(service) as (keyof typeof service)[]) {
      const original = service[key] as unknown;
      if (typeof original !== "function") continue;
      vi.spyOn(service as Record<string, (...a: unknown[]) => unknown>, key).mockImplementation((...args: unknown[]) => {
        calls.push(`${serviceName}.${String(key)}(${JSON.stringify(args)})`);
        return Promise.resolve([]);
      });
    }
  }
});
afterEach(() => {
  uninstallMapSize();
  cleanup();
  vi.restoreAllMocks();
});

async function openRequests(hash: string, s: Ship, afterOpen?: () => Promise<void>): Promise<string[]> {
  vi.spyOn(agentService, "getShips").mockImplementation(() => { calls.push("agentService.getShips([])"); return Promise.resolve([s]); });
  vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation((...a: unknown[]) => {
    calls.push(`navigationService.getSystemWaypoints(${JSON.stringify(a)})`);
    return Promise.resolve(waypoints);
  });
  vi.spyOn(navigationService, "getMarket").mockImplementation((...a: unknown[]) => {
    calls.push(`navigationService.getMarket(${JSON.stringify(a)})`);
    return Promise.resolve({ tradeGoods: [] } as unknown as Market);
  });
  vi.spyOn(marketService, "getSystemMarkets").mockImplementation((...a: unknown[]) => {
    calls.push(`marketService.getSystemMarkets(${JSON.stringify(a)})`);
    return Promise.resolve({ systemSymbol: "X1-A", markets: [] });
  });
  const route = parseHash(hash);
  if (route.kind !== "ship") throw new Error(`not a ship hash: ${hash}`);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
          <ShipSection symbol={route.symbol} tool={route.tool} />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: /S-1 · Frigate/ });
  // Let every read settle, and a second beat for anything a late answer would start.
  const settle = async () => { for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 20))); };
  await settle();
  if (afterOpen) {
    calls.length = 0;
    await afterOpen();
    await settle();
  }
  // The open is a set (as before meta#397: an open may ask twice for what it asks for); what a pick adds is counted raw, so a read sent twice shows.
  return afterOpen ? [...calls].sort() : [...new Set(calls)].sort();
}

describe("the Ship screen's request set on open (meta#396, criterion 5)", () => {
  it.each(STATES)("%s: the same requests whichever tool the hash opens, and no write", async (_name, s) => {
    const sets: string[][] = [];
    for (const hash of HASHES) {
      sets.push(await openRequests(hash, s));
      cleanup();
      calls = [];
    }
    for (const set of sets) {
      expect(set).toEqual(sets[0]);
      expect(set.filter((c) => c.startsWith("fleetService.") || /\.(?:get|is)\w*\(/.exec(c) === null)).toEqual([]);
    }
    expect(sets[0]).toMatchSnapshot();
  });
});

describe("the Cargo tool's elsewhere line (meta#397, criterion 5)", () => {
  const docked = ship("S-1", "DOCKED", WP);

  it("a pick reads the system's stored markets once, and no market of its own", async () => {
    const afterPick = await openRequests("#/ship/S-1/cargo", docked, async () => {
      fireEvent.click((await screen.findByText("IRON_ORE")).closest("button") as HTMLElement);
    });
    expect(afterPick).toEqual(['marketService.getSystemMarkets(["X1-A"])']);
  });

  it("with no pick the market of the other waypoint is never read, on any hash", async () => {
    for (const hash of HASHES) {
      const set = await openRequests(hash, docked);
      cleanup();
      calls = [];
      expect(set.filter((c) => c.startsWith("marketService.") || (c.includes(OTHER_MARKET) && c.startsWith("navigationService.getMarket")))).toEqual([]);
    }
  });
});
