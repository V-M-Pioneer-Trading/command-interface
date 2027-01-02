import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Contract, type Ship } from "../../api/agentService";
import { automationService, type AutopilotSnapshot, type ShipTask } from "../../api/automationService";
import { useShipActions } from "../../hooks/useShipActions";
import { useContractsQuery } from "../../hooks/queries";
import { shipEarnings } from "../../testing/earnings";
import { ROUTINES } from "../../testing/routines";
import { FleetSection } from "../fleet/FleetSection";
import { ShipTaskPanel } from "../ship/ShipTaskPanel";
import { ShipPanel } from "../system/ShipPanel";

const operator: Operator = { isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("t"), can: () => true };

const NOW = new Date("2027-01-01T02:32:00Z");

const ship = (extra: object = {}, nav: object = {}) =>
  ({
    symbol: "S-1",
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-C44", status: "IN_ORBIT", flightMode: "CRUISE", route: { destination: { symbol: "X1-A-C44" }, arrival: "2027-01-01T02:00:00Z" }, ...nav },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 12, capacity: 15, inventory: [] },
    cooldown: { shipSymbol: "S-1", totalSeconds: 60, remainingSeconds: 0, expiration: "" },
    frame: { symbol: "FRAME_MINER", name: "Miner" },
    reactor: { symbol: "R" },
    engine: { symbol: "E" },
    modules: [],
    mounts: [],
    registration: { role: "EXCAVATOR" },
    ...extra,
  }) as unknown as Ship;

const task = (extra: object = {}) =>
  ({
    shipSymbol: "S-1",
    taskKind: "mining",
    phase: "EXTRACT",
    asteroidWaypoint: "X1-A-C44",
    marketWaypoint: null,
    destinationWaypoint: null,
    tradeSymbol: null,
    contractId: null,
    unitsDelivered: 0,
    failureCount: 0,
    unrelatedFailureCount: 0,
    manual: false,
    pinnedKind: null,
    unable: [],
    cycleId: "c",
    cycleBeganAt: "2027-01-01T02:14:00Z",
    confirmedCycle: "none",
    pauseState: null,
    ...extra,
  }) as unknown as ShipTask;

const contractTask = task({
  taskKind: "contract",
  phase: "CONTRACT_TRAVEL_TO_DESTINATION",
  asteroidWaypoint: "X1-A-H58",
  contractId: "k",
  tradeSymbol: "COPPER_ORE",
  marketWaypoint: "X1-A-B7",
  destinationWaypoint: "X1-A-H58",
  unitsDelivered: 48,
});

let rows: ShipTask[];
let status: AutopilotSnapshot;
let theShip: Ship;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  rows = [task()];
  status = { status: "armed", mode: "live" };
  theShip = ship();
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve([theShip]));
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  vi.spyOn(agentService, "getContracts").mockResolvedValue([
    { id: "k", terms: { payment: { onAccepted: 1, onFulfilled: 1 }, deliver: [{ tradeSymbol: "COPPER_ORE", destinationSymbol: "X1-A-H58", unitsRequired: 120, unitsFulfilled: 48 }] } } as unknown as Contract,
  ]);
  vi.spyOn(automationService, "getStatus").mockImplementation(() => Promise.resolve(status));
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() => Promise.resolve(rows));
  vi.spyOn(automationService, "getRoutines").mockResolvedValue(ROUTINES);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const settle = async () => { for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 20))); };

async function draw(children: React.ReactNode) {
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })}>
      <AlertContext.Provider value={{ alerts: [], pushAlert: () => 1, dismiss: () => undefined }}>
        <OperatorContext.Provider value={operator}>{children}</OperatorContext.Provider>
      </AlertContext.Provider>
    </QueryClientProvider>,
  );
  await settle();
  return view;
}

/** The Ship screen's panel, beside the contracts read that screen makes. */
function TaskPanel() {
  useContractsQuery();
  return <ShipTaskPanel ship={theShip} />;
}
function MapPanel() {
  const actions = useShipActions("S-1");
  return <ShipPanel ship={theShip} read={rows[0] ?? null} course={null} waypoints={[]} actions={actions} onCancel={vi.fn()} onDeselect={vi.fn()} />;
}

const full = () => screen.getByRole("group", { name: "Routine" });
const text = () => full().textContent;
const lit = () => {
  const step = full().querySelector<HTMLElement>('[aria-current="step"]');
  if (!step) throw new Error("no step is lit");
  return step;
};

describe("the routine in full (Ship screen)", () => {
  it("draws mining's five steps and two loops, Extract lit, with the hold and the cycle's start", async () => {
    theShip = ship({ cooldown: { remainingSeconds: 42, expiration: "2027-01-01T02:32:42Z" } });
    await draw(<TaskPanel />);
    expect([...full().querySelectorAll("[data-step]")].map((e) => e.getAttribute("data-step"))).toEqual(["TRAVEL_TO_ASTEROID", "SURVEY", "EXTRACT", "TRAVEL_TO_MARKET", "SELL"]);
    expect(text()).toContain("Fly to the field C44");
    expect(text()).toContain("Repeat until the hold is full");
    expect(text()).toContain("hold 12 of 15");
    expect(text()).toContain("Repeat until the hold is empty");
    expect(text()).toContain("Fly to the best market");
    expect(text()).toContain("End of the cycle");
    expect(lit().textContent).toMatch(/Extract.*cooling down 42 s.*Now/);
    expect(text()).toMatch(/began \d\d:\d\d · 18 min so far/);
    expect(screen.queryByText("Phase")).toBeNull();
    expect(screen.getByRole("link", { name: /See the Mining routine/ }).getAttribute("href")).toBe("#/autopilot/routines/mining");
    expect(within(full()).queryByRole("button")).toBeNull();
  });

  it("fills a contract ship's places from its task and counts the delivered units", async () => {
    rows = [contractTask];
    theShip = ship({}, { status: "IN_TRANSIT", route: { destination: { symbol: "X1-A-H58" }, arrival: "2027-01-01T02:38:00Z" } });
    await draw(<TaskPanel />);
    expect(text()).toContain("Fly to the market B7");
    expect(text()).toContain("Fly to the delivery point H58");
    expect(text()).toContain("Fly to a market for the other goods");
    expect(text()).toContain("Repeat until everything is delivered48 of 120 units");
    expect(lit().textContent).toMatch(/H58.*arrives in 6 min/);
  });

  it("shows a step failing three times red, with the count and the reason", async () => {
    rows = [task({ failureCount: 3 })];
    await draw(<TaskPanel />);
    expect(lit().className).toContain("is-failing");
    expect(lit().textContent).toContain("Failed 3× in a row: the action was refused or went wrong");
  });

  it("gives the other reason when no service answered", async () => {
    rows = [task({ unrelatedFailureCount: 4 })];
    await draw(<TaskPanel />);
    expect(lit().textContent).toContain("Failed 4× in a row: a service could not be reached or turned us away");
  });

  it("shows an interrupted Shadow cycle as stopped, never as running", async () => {
    status = { status: "armed", mode: "shadow" };
    rows = [task({ confirmedCycle: "interrupted" })];
    theShip = ship({ cooldown: { remainingSeconds: 42, expiration: "2027-01-01T02:32:42Z" } });
    await draw(<TaskPanel />);
    expect(lit().className).toContain("is-stopped");
    expect(lit().textContent).toContain("Stopped");
    expect(lit().textContent).not.toMatch(/Now|cooling/);
    expect(text()).toContain("in Shadow nothing is sent until a cycle is confirmed again");
  });

  it("says after an Abort that arming Live resumes it, and nothing of Shadow or confirming", async () => {
    status = { status: "aborted", mode: null } as unknown as AutopilotSnapshot;
    rows = [task({ confirmedCycle: "interrupted" })];
    await draw(<><TaskPanel /><FleetSection /></>);
    const said = document.body.textContent;
    expect(said).toContain("Stopped: the autopilot is aborted and nothing is sent; arming Live resumes it.");
    expect(said).toContain("Stopped at: Extract · the autopilot is aborted and nothing is sent; arming Live resumes it");
    expect(said).not.toMatch(/in Shadow|confirmed again/);
  });

  it("counts the contract's delivered units, not only this task's", async () => {
    vi.spyOn(agentService, "getContracts").mockResolvedValue([
      { id: "k", terms: { payment: { onAccepted: 1, onFulfilled: 1 }, deliver: [{ tradeSymbol: "COPPER_ORE", destinationSymbol: "X1-A-H58", unitsRequired: 100, unitsFulfilled: 40 }] } } as unknown as Contract,
    ]);
    rows = [task({ ...contractTask, unitsDelivered: 0 })];
    await draw(<TaskPanel />);
    expect(text()).toContain("40 of 100 units");
  });

  it("names both reasons when both counts are above 0", async () => {
    rows = [task({ failureCount: 1, unrelatedFailureCount: 5 })];
    await draw(<TaskPanel />);
    expect(lit().textContent).toContain("Failed 6× in a row: the action was refused or went wrong, and a service could not be reached or turned us away");
  });

  it.each([
    ["finishing", "finishes the action under way, then waits where it is"],
    ["waiting", "This ship waits where it is"],
  ])("says what a paused ship does (%s)", async (pauseState, words) => {
    status = { status: "paused", mode: "live" };
    rows = [task({ pauseState })];
    await draw(<TaskPanel />);
    expect(screen.getByText(new RegExp(words))).toBeTruthy();
    expect(lit().className).toContain("is-paused");
  });

  it("says a manual ship has no routine", async () => {
    rows = [task({ manual: true })];
    await draw(<TaskPanel />);
    expect(screen.getByText(/No routine: taking a ship ends its task/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Routine" })).toBeNull();
  });

  it("says No task for a ship without one", async () => {
    rows = [];
    await draw(<TaskPanel />);
    expect(screen.getByText("No task")).toBeTruthy();
  });

  it("shows an unknown action name as it is", async () => {
    vi.spyOn(automationService, "getRoutines").mockResolvedValue([{ kind: "construction", steps: [{ name: "HAUL", action: "haulBeams", place: "site", then: "end" }] }]);
    rows = [task({ taskKind: "construction", phase: "HAUL" })];
    await draw(<TaskPanel />);
    expect(lit().textContent).toContain("haulBeams · site");
  });

  it.each([
    ["a service without the read", () => vi.spyOn(automationService, "getRoutines").mockResolvedValue(null)],
    ["a failed read", () => vi.spyOn(automationService, "getRoutines").mockRejectedValue(new Error("boom"))],
    ["an unknown phase", () => { rows = [task({ phase: "DRILL_DEEP" })]; }],
  ])("keeps the task and phase words with %s, and draws no step", async (_name, arrange) => {
    arrange();
    await draw(<TaskPanel />);
    expect(screen.getByText("Phase")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Routine" })).toBeNull();
    expect(screen.queryByText(/No task|No routine/)).toBeNull();
  });
});

describe("the routine in one line", () => {
  it.each([
    ["Fleet's ship card", <FleetSection key="f" />, () => screen.getByRole("region", { name: "Ship" })],
    ["the map's ship panel", <MapPanel key="m" />, () => document.body],
  ])("stands on %s with its loops framed and the current step lit", async (_name, element, card) => {
    theShip = ship({ cooldown: { remainingSeconds: 42, expiration: "2027-01-01T02:32:42Z" } });
    await draw(element);
    const line = within(card()).getByRole("group", { name: "Routine" });
    expect(line.querySelectorAll("[data-loop]")).toHaveLength(2);
    expect(line.querySelector('[aria-current="step"]')?.textContent).toBe("Extract");
    expect(card().textContent).toContain("Extract · cooling down 42 s");
    expect(card().textContent).toContain("Until the hold is full12 of 15");
    expect(card().textContent).not.toContain("extract ·");
  });

  it("names the pause and the failure in the Now line", async () => {
    status = { status: "paused", mode: "live" };
    rows = [task({ pauseState: "finishing", failureCount: 3 })];
    await draw(<FleetSection />);
    const card = screen.getByRole("region", { name: "Ship" });
    expect(card.textContent).toContain("Extract · finishing action · Failed 3× in a row");
    expect(card.textContent.match(/finishing action/g)).toHaveLength(1);
  });

  it("keeps the row of the Fleet table in words", async () => {
    await draw(<FleetSection />);
    expect(screen.getByRole("table").textContent).toContain("· extract");
    expect(within(screen.getByRole("table")).queryByRole("group", { name: "Routine" })).toBeNull();
  });

  it("keeps today's card when the read is not there", async () => {
    vi.spyOn(automationService, "getRoutines").mockResolvedValue(null);
    await draw(<FleetSection />);
    expect(screen.getByRole("region", { name: "Ship" }).textContent).toContain("Mining · extract");
    expect(screen.queryByRole("group", { name: "Routine" })).toBeNull();
  });

  it("reads the routines once, however long the page stays", async () => {
    await draw(<><FleetSection /><TaskPanel /><MapPanel /></>);
    expect(vi.mocked(automationService.getRoutines)).toHaveBeenCalledTimes(1);
  });
});
