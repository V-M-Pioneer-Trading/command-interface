import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { shipEarnings } from "../../testing/earnings";
import { agentService, type Ship } from "../../api/agentService";
import { automationService, type AutopilotSnapshot, type ShipTask } from "../../api/automationService";
import { useShipActions } from "../../hooks/useShipActions";
import { ShipPanel } from "../system/ShipPanel";
import { FleetSection } from "./FleetSection";
import { pauseWords } from "./pauseWords";

const operator: Operator = { isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("t"), can: () => true };
const ship = (symbol: string) =>
  ({
    symbol,
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-A1", status: "DOCKED", flightMode: "CRUISE", route: { destination: { symbol: "X1-A-Z9" }, arrival: "2099-01-01T00:00:00Z" } },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 0, capacity: 40 },
    frame: { symbol: "FRAME_MINER", name: "Miner" },
    registration: { role: "EXCAVATOR" },
  }) as unknown as Ship;
const task = (shipSymbol: string, pauseState?: "finishing" | "waiting" | null) =>
  ({ shipSymbol, taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-B1", contractId: null, manual: false, pinnedKind: null, ...(pauseState === undefined ? {} : { pauseState }) }) as unknown as ShipTask;

let status: AutopilotSnapshot["status"];
let rows: ShipTask[];

beforeEach(() => {
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  status = "paused";
  rows = [task("S-1", "finishing"), task("S-2", "waiting"), task("S-3", null), task("S-4")];
  vi.spyOn(agentService, "getShips").mockResolvedValue([ship("S-1"), ship("S-2"), ship("S-3"), ship("S-4")]);
  vi.spyOn(automationService, "getStatus").mockImplementation(() => Promise.resolve({ mode: "live", status } as AutopilotSnapshot));
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() => Promise.resolve(rows));
});
afterEach(cleanup);

const wrap = (children: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AlertContext.Provider value={{ alerts: [], pushAlert: vi.fn(() => 1), dismiss: vi.fn() }}>
      <OperatorContext.Provider value={operator}>{children}</OperatorContext.Provider>
    </AlertContext.Provider>
  </QueryClientProvider>
);
const rowOf = (symbol: string) => screen.getByRole("button", { name: symbol }).closest("tr") as HTMLElement;

function Panel({ symbol }: { symbol: string }) {
  const actions = useShipActions(symbol);
  const read = rows.find((r) => r.shipSymbol === symbol);
  return <ShipPanel ship={ship(symbol)} read={read ?? null} course={null} waypoints={[]} actions={actions} onCancel={vi.fn()} onDeselect={vi.fn()} />;
}

describe("paused per-ship words (meta#345 item 2)", () => {
  it("pauseWords: both words only while paused with a pause state, else null", () => {
    const snap = (s: AutopilotSnapshot["status"]) => ({ mode: "live", status: s }) as AutopilotSnapshot;
    expect(pauseWords(snap("paused"), task("S", "finishing"))).toBe("finishing action");
    expect(pauseWords(snap("paused"), task("S", "waiting"))).toBe("waiting");
    expect(pauseWords(snap("paused"), task("S", null))).toBeNull();
    expect(pauseWords(snap("paused"), task("S"))).toBeNull();
    expect(pauseWords(snap("paused"), null)).toBeNull();
    expect(pauseWords(snap("armed"), task("S", "finishing"))).toBeNull();
    expect(pauseWords(undefined, task("S", "finishing"))).toBeNull();
  });

  it("the Fleet list shows both words while paused, none for a null or absent pause state", async () => {
    render(wrap(<FleetSection />));
    await waitFor(() => { expect(rowOf("S-1").textContent).toContain("finishing action"); });
    expect(rowOf("S-2").textContent).toContain("waiting");
    expect(rowOf("S-3").textContent).not.toMatch(/finishing action|waiting/);
    expect(rowOf("S-4").textContent).not.toMatch(/finishing action|waiting/);
  });

  it("the Fleet list shows neither word while the autopilot is not paused", async () => {
    status = "armed";
    render(wrap(<FleetSection />));
    await screen.findByRole("table");
    await waitFor(() => { expect(within(screen.getByRole("table")).getAllByText(/extract/).length).toBe(4); });
    expect(screen.queryByText("finishing action")).toBeNull();
    expect(screen.queryByText("waiting")).toBeNull();
  });

  it("the ship panel shows the word while paused and none when not paused", async () => {
    const view = render(wrap(<Panel symbol="S-1" />));
    expect(await screen.findByText(/finishing action/)).toBeTruthy();
    view.unmount();
    status = "armed";
    render(wrap(<Panel symbol="S-1" />));
    await screen.findByText(/extract/);
    expect(screen.queryByText(/finishing action/)).toBeNull();
  });

  it("the ship panel shows waiting for a waiting ship", async () => {
    render(wrap(<Panel symbol="S-2" />));
    expect(await screen.findByText(/· waiting/)).toBeTruthy();
  });
});

