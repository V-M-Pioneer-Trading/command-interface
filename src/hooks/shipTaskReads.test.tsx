import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../context/AlertProvider";
import { OperatorContext, type Operator } from "../context/OperatorContext";
import { shipEarnings } from "../testing/earnings";
import { agentService, type Ship } from "../api/agentService";
import { navigationService } from "../api/navigationService";
import { ActivityTab } from "../components/overview/ActivityTab";
import { NOTHING_PICKABLE } from "../components/overview/pickTargets";
import { FleetSection } from "../components/fleet/FleetSection";
import { ShipTaskPanel } from "../components/ship/ShipTaskPanel";

// The tasks of the whole fleet are one request per poll, however many screens show them. These tests stub `fetch`
// and count what reaches automation-service, so they say nothing about which service method asks.
const BULK = "/api/automation/v1/autopilot/ships";
const LATENCY_MS = 100;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const operator = (isSignedIn: boolean): Operator => ({
  isLoaded: true,
  isSignedIn,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: () => false,
});

const ship = (symbol: string) =>
  ({
    symbol,
    registration: { role: "EXCAVATOR" },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    nav: {
      systemSymbol: "X1-A",
      waypointSymbol: "X1-A-A1",
      status: "DOCKED",
      route: { origin: { symbol: "X1-A-A1" }, destination: { symbol: "X1-A-A1" }, arrival: "2099-01-01T01:00:00.000Z" },
    },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 10, capacity: 40 },
  }) as unknown as Ship;

const task = (shipSymbol: string) => ({ shipSymbol, taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: null });

const symbols = (n: number) => Array.from({ length: n }, (_, i) => `S-${String(i + 1)}`);

let seen: string[];
// What the bulk route answers; the single route answers a task for any ship.
let bulk: () => Response;

const bulkCalls = () => seen.filter((p) => p === BULK).length;
const singleCalls = () => seen.filter((p) => p.startsWith(`${BULK}/`)).length;

beforeEach(() => {
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  seen = [];
  bulk = () => json({ tasks: [] });
  vi.stubGlobal("fetch", (req: Request) => {
    const path = new URL(req.url).pathname;
    seen.push(path);
    const single = /^\/api\/automation\/v1\/autopilot\/ships\/(.+)$/.exec(path)?.[1];
    const res = path === BULK ? bulk() : single ? json({ task: task(single) }) : json({}, 404);
    return new Promise((resolve) => setTimeout(() => { resolve(res); }, LATENCY_MS));
  });
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue({ data: [] } as never);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

let client: QueryClient;
const mount = (ui: React.ReactNode, signedIn = true) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={operator(signedIn)}>{ui}</OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
};
// Past the stub's latency, so the read has settled: a pending read says Task unknown too.
const answered = () => new Promise((resolve) => setTimeout(resolve, LATENCY_MS * 4));
// One second at a time, so each timer and the fetch it starts settle before the next second.
const seconds = async (n: number) => {
  for (let i = 0; i < n; i++) await act(() => vi.advanceTimersByTimeAsync(1_000));
};
// A pending read says Task unknown too, so a test waits for the stub to have answered, with room for a loaded machine.
const SLOW = { timeout: 5_000 };
const rowsOf = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

describe("one task read per poll", () => {
  it("asks once at mount and once per 5 s tick for 50 ships, with the Fleet table and the Overview activity both mounted", async () => {
    vi.useFakeTimers();
    const fleet = symbols(50).map(ship);
    vi.spyOn(agentService, "getShips").mockResolvedValue(fleet);
    bulk = () => json({ tasks: symbols(50).map(task) });
    mount(
      <>
        <FleetSection />
        <ActivityTab pickable={NOTHING_PICKABLE} onPick={() => undefined} />
      </>,
    );

    // The ships answer first, then the one task read goes out; its poll is a period of 5 s from there, so each 5 s window holds one tick.
    await seconds(3);
    expect(bulkCalls()).toBe(1);
    expect(singleCalls()).toBe(0);

    await seconds(5);
    expect(bulkCalls()).toBe(2);
    await seconds(5);
    expect(bulkCalls()).toBe(3);
    expect(singleCalls()).toBe(0);
  });

  it("the Ship screen's task panel reads the same entry: one request, the ship's task picked from the answer", async () => {
    const first = ship("S-1");
    vi.spyOn(agentService, "getShips").mockResolvedValue([first]);
    bulk = () => json({ tasks: [task("S-1"), task("S-2")] });
    mount(<ShipTaskPanel ship={first} />);
    expect(await screen.findByText("extract")).toBeTruthy();
    expect(bulkCalls()).toBe(1);
    expect(singleCalls()).toBe(0);
  });

  it("reads the one task read for a signed-out visitor too (public, no header)", async () => {
    vi.spyOn(agentService, "getShips").mockResolvedValue(symbols(3).map(ship));
    mount(<FleetSection />, false);
    expect(await screen.findByRole("button", { name: "S-1" })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS * 4));
    expect(bulkCalls()).toBe(1);
    expect(singleCalls()).toBe(0);
  });
});

describe("what the one read says about each ship", () => {
  beforeEach(() => {
    vi.spyOn(agentService, "getShips").mockResolvedValue(symbols(3).map(ship));
  });
  const rowOf = (symbol: string) => rowsOf().find((r) => r.textContent.includes(symbol))?.textContent ?? "";

  it("shows the task of a ship in the answer and Idle pool for a ship missing from it", async () => {
    bulk = () => json({ tasks: [task("S-1"), task("S-3")] });
    mount(<FleetSection />);
    await waitFor(() => { expect(bulkCalls()).toBe(1); }, SLOW);
    await answered();
    await waitFor(() => { expect(rowOf("S-2")).toContain("Idle pool"); }, SLOW);
    expect(rowOf("S-1")).toMatch(/Mining/);
    expect(rowOf("S-3")).toMatch(/Mining/);
  });

  it("shows Idle pool for every ship when the route answers 404 (no fleet scheduler)", async () => {
    bulk = () => json({ error: { message: "not found" } }, 404);
    mount(<FleetSection />);
    await waitFor(() => { expect(bulkCalls()).toBe(1); }, SLOW);
    await answered();
    await waitFor(() => { expect(rowOf("S-1")).toContain("Idle pool"); }, SLOW);
    for (const symbol of symbols(3)) expect(rowOf(symbol)).toContain("Idle pool");
  });

  it("shows Task unknown for every ship when the read fails", async () => {
    bulk = () => json({ error: { message: "boom" } }, 500);
    mount(<FleetSection />);
    // Failed once and retried once (the read retries at most once): settled as failed, not still pending.
    await waitFor(() => { expect(bulkCalls()).toBe(2); }, SLOW);
    await answered();
    expect(bulkCalls()).toBe(2);
    await waitFor(() => { expect(rowOf("S-1")).toContain("Task unknown"); }, SLOW);
    for (const symbol of symbols(3)) expect(rowOf(symbol)).toContain("Task unknown");
    expect(singleCalls()).toBe(0);
  });
});
