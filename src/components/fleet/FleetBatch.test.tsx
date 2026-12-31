import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { NO_CONTROL_SCOPE_REASON, OperatorContext, type Operator } from "../../context/OperatorContext";
import { shipEarnings } from "../../testing/earnings";
import { agentService, type Ship } from "../../api/agentService";
import { fleetService } from "../../api/fleetService";
import { navigationService } from "../../api/navigationService";
import { queryKeys } from "../../hooks/queryKeys";
import { automationService, type AutopilotSnapshot, type ShipTask } from "../../api/automationService";
import { useShipActions } from "../../hooks/useShipActions";
import { ManualControlButton } from "../ship/ManualControlButton";
import { FleetSection } from "./FleetSection";

const BUSY = "Another action is running";

const operator = (extra: Partial<Operator> = {}): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: () => true,
  ...extra,
});

const ship = (symbol: string, system = "X1-A", status: "DOCKED" | "IN_ORBIT" | "IN_TRANSIT" = "DOCKED", waypoint = `${system}-A1`) =>
  ({
    symbol,
    frame: { symbol: "FRAME_PROBE" },
    nav: { systemSymbol: system, waypointSymbol: waypoint, status, route: { destination: { symbol: `${system}-Z9` } } },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 0, capacity: 40 },
  }) as Ship;

let fleet: Ship[];
/** Ship symbol -> its task row (absent: no row). */
let tasks: Record<string, Partial<ShipTask>>;
let snapshot: Partial<AutopilotSnapshot>;
const pushAlert = vi.fn(() => 1);

const row = (manual: boolean) => ({ taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-B1", contractId: null, manual }) as Partial<ShipTask>;

let client: QueryClient;
const tree = (op: Operator, extra?: React.ReactNode) => (
  <QueryClientProvider client={client}>
    <AlertContext.Provider value={{ alerts: [], pushAlert, dismiss: vi.fn() }}>
      <OperatorContext.Provider value={op}>
        <FleetSection />
        {extra}
      </OperatorContext.Provider>
    </AlertContext.Provider>
  </QueryClientProvider>
);
const mount = (op = operator(), extra?: React.ReactNode) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(tree(op, extra));
};

const take = () => vi.spyOn(automationService, "takeManualControl");
const back = () => vi.spyOn(automationService, "returnToAutopilot");

const getShipTasks = () => vi.spyOn(automationService, "getShipTasks");

const protoDialog = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
beforeEach(() => {
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  protoDialog.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  protoDialog.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  pushAlert.mockClear();
  fleet = [ship("S-1"), ship("S-2"), ship("S-3")];
  tasks = { "S-1": row(false), "S-2": row(false), "S-3": row(true) };
  snapshot = { mode: "shadow", status: "armed" };
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
  vi.spyOn(automationService, "getStatus").mockImplementation(() => Promise.resolve(snapshot as AutopilotSnapshot));
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() =>
    Promise.resolve(Object.entries(tasks).map(([shipSymbol, t]) => ({ ...t, shipSymbol }) as ShipTask)),
  );
  vi.spyOn(automationService, "takeManualControl").mockImplementation((s) => {
    tasks[s] = row(true);
    return Promise.resolve({} as never);
  });
  vi.spyOn(automationService, "returnToAutopilot").mockImplementation((s) => {
    tasks[s] = row(false);
    return Promise.resolve({} as never);
  });
});
afterEach(() => {
  cleanup();
  delete protoDialog.showModal;
  delete protoDialog.close;
});

const tick = (symbol: string) => { fireEvent.click(screen.getByRole("checkbox", { name: `Select ${symbol}` })); };
const bar = () => screen.queryByRole("region", { name: "Fleet actions" });
const btn = (name: RegExp | string) => screen.getByRole<HTMLButtonElement>("button", { name });
/** Lets a write that a tick or a click wrongly started get to its spy: a synchronous "not called" cannot fail. */
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
const ready = async () => { await screen.findByRole("table"); await waitFor(() => { expect(getShipTasks()).toHaveBeenCalled(); }); await screen.findByText("Mining 2"); };

describe("the bar", () => {
  it("is not there with nothing ticked, says how many are ticked and offers each action with its exact count", async () => {
    mount();
    await ready();
    expect(bar()).toBeNull();
    tick("S-1");
    tick("S-2");
    tick("S-3");
    const region = within(screen.getByRole("region", { name: "Fleet actions" }));
    expect(region.getByText("3 ships ticked")).toBeTruthy();
    expect(btn("Take manual control (2)")).toBeTruthy();
    expect(btn("Back to autopilot (1)")).toBeTruthy();
    expect(btn(/^Set course… \(3\)$/)).toBeTruthy();
  });

  it("hides an action that applies to no ticked ship", async () => {
    mount();
    await ready();
    tick("S-3");
    expect(screen.queryByRole("button", { name: /Take manual control/ })).toBeNull();
    expect(btn("Back to autopilot (1)")).toBeTruthy();
  });

  it("counts a ship whose task read did not answer in neither take nor back", async () => {
    getShipTasks().mockRejectedValue(new Error("down"));
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(getShipTasks()).toHaveBeenCalled(); });
    tick("S-1");
    expect(screen.getByText("1 ship ticked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Take manual control/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Back to autopilot/ })).toBeNull();
  });

  it("sends nothing on a tick, the header tick or a filter change", async () => {
    mount();
    await ready();
    tick("S-1");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown ships" }));
    await flush();
    expect(take()).not.toHaveBeenCalled();
    expect(back()).not.toHaveBeenCalled();
    expect(vi.spyOn(agentService, "getShips")).toHaveBeenCalledTimes(1);
    expect(getShipTasks()).toHaveBeenCalledTimes(1);
  });

  it("header tick: unchecked, mixed, then checked once every shown ship is ticked", async () => {
    mount();
    await ready();
    const header = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Select all shown ships" });
    expect(header().checked).toBe(false);
    expect(header().indeterminate).toBe(false);
    tick("S-1");
    expect(header().indeterminate).toBe(true);
    fireEvent.click(header());
    expect(screen.getByText("3 ships ticked")).toBeTruthy();
    expect(header().checked).toBe(true);
    expect(header().indeterminate).toBe(false);
    fireEvent.click(header());
    expect(bar()).toBeNull();
  });

  it("keeps only ticked ships that are still shown, and a dropped tick does not return", async () => {
    mount();
    await ready();
    tick("S-1");
    tick("S-3");
    expect(screen.getByText("2 ships ticked")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("group", { name: "Kind of work" })).getByRole("button", { name: /Manual/ }));
    expect(screen.getByText("1 ship ticked")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("group", { name: "Kind of work" })).getByRole("button", { name: /^All/ }));
    expect(screen.getByText("1 ship ticked")).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Select S-1" }).checked).toBe(false);
  });
});

describe("take manual control and back to autopilot", () => {
  it("criterion 2: two autopilot ships of three: two calls, none for the manual one, then Back (3) from one refresh", async () => {
    mount();
    await ready();
    tick("S-1");
    tick("S-2");
    tick("S-3");
    fireEvent.click(btn("Take manual control (2)"));
    expect(await screen.findByText("2 done, 0 failed")).toBeTruthy();
    expect(take().mock.calls.map((c) => c[0])).toEqual(["S-1", "S-2"]);
    expect(await screen.findByRole("button", { name: "Back to autopilot (3)" })).toBeTruthy();
    expect(getShipTasks()).toHaveBeenCalledTimes(2);
    expect(vi.spyOn(agentService, "getShips")).toHaveBeenCalledTimes(1);
    expect(back()).not.toHaveBeenCalled();
    expect(pushAlert).not.toHaveBeenCalled();
  });

  it("sends back-to-autopilot once per manual ship", async () => {
    tasks = { "S-1": row(true), "S-2": row(true), "S-3": row(true) };
    mount();
    await screen.findByText("Manual 3");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown ships" }));
    fireEvent.click(btn("Back to autopilot (3)"));
    expect(await screen.findByText("3 done, 0 failed")).toBeTruthy();
    expect(back()).toHaveBeenCalledTimes(3);
  });

  it("one failure does not stop the rest: one sticky alert names the failed ship, no retry", async () => {
    take().mockImplementation((s) => (s === "S-1" ? Promise.reject(new Error("boom")) : Promise.resolve({} as never)));
    mount();
    await ready();
    tick("S-1");
    tick("S-2");
    fireEvent.click(btn("Take manual control (2)"));
    expect(await screen.findByText("1 done, 1 failed")).toBeTruthy();
    expect(take()).toHaveBeenCalledTimes(2);
    expect(pushAlert).toHaveBeenCalledTimes(1);
    const [message, options] = pushAlert.mock.calls[0] as unknown as [string, { sticky?: boolean }];
    expect(message).toContain("S-1");
    expect(message).toContain("boom");
    expect(message).not.toContain("S-2");
    expect(options.sticky).toBe(true);
    // A failed call may have landed: still one refresh of the tasks, none of the ships.
    await waitFor(() => { expect(getShipTasks()).toHaveBeenCalledTimes(2); });
    expect(vi.spyOn(agentService, "getShips")).toHaveBeenCalledTimes(1);
  });

  it("refreshes the tasks once even when every call failed (a failed call may have landed)", async () => {
    take().mockRejectedValue(new Error("boom"));
    mount();
    await ready();
    tick("S-1");
    tick("S-2");
    fireEvent.click(btn("Take manual control (2)"));
    expect(await screen.findByText("0 done, 2 failed")).toBeTruthy();
    await waitFor(() => { expect(getShipTasks()).toHaveBeenCalledTimes(2); });
    expect(vi.spyOn(agentService, "getShips")).toHaveBeenCalledTimes(1);
    expect(take()).toHaveBeenCalledTimes(2);
  });

  it("an offline pause does not hold the writes back (networkMode always)", async () => {
    mount();
    await ready();
    tick("S-1");
    onlineManager.setOnline(false);
    try {
      fireEvent.click(btn("Take manual control (1)"));
      await waitFor(() => { expect(take()).toHaveBeenCalledTimes(1); }, { timeout: 1500 });
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("a double click in one tick sends each ship once", async () => {
    mount();
    await ready();
    tick("S-1");
    tick("S-2");
    const b = btn("Take manual control (2)");
    act(() => { fireEvent.click(b); fireEvent.click(b); });
    await screen.findByText("2 done, 0 failed");
    expect(take()).toHaveBeenCalledTimes(2);
    expect(getShipTasks()).toHaveBeenCalledTimes(2);
  });

  it("refuses a second batch while one runs, also after a remount", async () => {
    let release: () => void = () => undefined;
    take().mockImplementation(() => new Promise((resolve) => { release = () => { resolve({} as never); }; }));
    const first = mount();
    await ready();
    tick("S-1");
    tick("S-2");
    fireEvent.click(btn("Take manual control (2)"));
    await waitFor(() => { expect(btn("Take manual control (2)").disabled).toBe(true); });
    expect(btn("Take manual control (2)").title).toBe(BUSY);
    first.unmount();
    render(tree(operator()));
    await screen.findByRole("table");
    tick("S-1");
    tick("S-2");
    expect(btn("Take manual control (2)").disabled).toBe(true);
    expect(btn("Take manual control (2)").title).toBe(BUSY);
    fireEvent.click(btn("Take manual control (2)"));
    expect(take()).toHaveBeenCalledTimes(1);
    await act(async () => { release(); await Promise.resolve(); });
  });

  it("locks the panels of a ship in the running batch", async () => {
    let release: () => void = () => undefined;
    take().mockImplementation(() => new Promise((resolve) => { release = () => { resolve({} as never); }; }));
    function Probe() {
      const { blocked } = useShipActions("S-2");
      return (
        <div>
          <output aria-label="blocked">{blocked ?? "free"}</output>
          <ManualControlButton symbol="S-2" />
        </div>
      );
    }
    mount(operator(), <Probe />);
    await ready();
    expect(screen.getByLabelText("blocked").textContent).toBe("free");
    tick("S-1");
    tick("S-2");
    fireEvent.click(btn("Take manual control (2)"));
    await waitFor(() => { expect(screen.getByLabelText("blocked").textContent).toBe(BUSY); });
    const own = screen.getAllByRole<HTMLButtonElement>("button", { name: /Take manual control$/ }).at(-1);
    expect(own?.disabled).toBe(true);
    expect(own?.title).toBe(BUSY);
    await act(async () => { release(); await Promise.resolve(); });
    await waitFor(() => { expect(take()).toHaveBeenCalledTimes(2); });
    await act(async () => { release(); await Promise.resolve(); });
    await waitFor(() => { expect(screen.getByLabelText("blocked").textContent).toBe("free"); });
  });

  it("stops sending when the operator signs out mid-batch and names the unsent ships", async () => {
    const releases: (() => void)[] = [];
    take().mockImplementation(() => new Promise((resolve) => { releases.push(() => { resolve({} as never); }); }));
    const view = mount();
    await ready();
    tick("S-1");
    tick("S-2");
    fireEvent.click(btn("Take manual control (2)"));
    await waitFor(() => { expect(take()).toHaveBeenCalledTimes(1); });
    view.rerender(tree(operator({ getToken: () => Promise.resolve(null) })));
    await act(async () => { releases[0]?.(); await Promise.resolve(); });
    await waitFor(() => { expect(pushAlert).toHaveBeenCalled(); });
    expect(take()).toHaveBeenCalledTimes(1);
    expect((pushAlert.mock.calls[0] as unknown as [string])[0]).toContain("S-2");
    expect((pushAlert.mock.calls[0] as unknown as [string])[0]).toContain("signed out");
  });
});

describe("gating", () => {
  it("without fleet:control the buttons are disabled with the reason and ticking works", async () => {
    mount(operator({ can: () => false }));
    await ready();
    tick("S-1");
    expect(btn("Take manual control (1)").disabled).toBe(true);
    expect(btn("Take manual control (1)").title).toBe(NO_CONTROL_SCOPE_REASON);
    fireEvent.click(btn("Take manual control (1)"));
    await flush();
    expect(take()).not.toHaveBeenCalled();
  });
});

describe("manual control key (meta#345 item 4)", () => {
  it("a Fleet batch sends no second take or back for a ship whose hand press is in flight, and still handles the others", async () => {
    let release: () => void = () => undefined;
    // The hand press for S-1 is the button's own mutation: here a real ManualControlButton whose call hangs.
    take().mockImplementation((s) =>
      s === "S-1" ? new Promise((resolve) => { release = () => { resolve({} as never); }; }) : Promise.resolve({} as never),
    );
    mount(operator(), <ManualControlButton symbol="S-1" />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Take manual control" }));
    await waitFor(() => { expect(take()).toHaveBeenCalledTimes(1); });
    tick("S-1");
    tick("S-2");
    fireEvent.click(btn(/^Take manual control \(2\)/));
    await screen.findByText("1 done, 1 failed");
    expect(take().mock.calls.filter(([s]) => s === "S-1")).toHaveLength(1);
    expect(take().mock.calls.filter(([s]) => s === "S-2")).toHaveLength(1);
    expect(pushAlert).toHaveBeenCalledWith(expect.stringContaining(`S-1 (${BUSY})`), { sticky: true });
    await act(async () => { release(); await Promise.resolve(); });
  });
});

describe("set course", () => {
  const wp = (symbol: string, traits: string[] = []) => ({ symbol, type: "PLANET", x: 0, y: 0, traits: traits.map((t) => ({ symbol: t })) });
  const waypointsOf = () => vi.spyOn(navigationService, "getSystemWaypoints");
  const orbit = () => vi.spyOn(fleetService, "orbit");
  const navigate = () => vi.spyOn(fleetService, "navigate");
  const dialog = () => within(screen.getByRole("dialog"));

  beforeEach(() => {
    fleet = [ship("S-1", "X1-A", "DOCKED"), ship("S-2", "X1-A", "IN_ORBIT"), ship("S-3", "X1-B", "DOCKED", "X1-B-A1"), ship("S-4", "X1-A", "IN_TRANSIT")];
    tasks = {};
    vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation((system) =>
      Promise.resolve({ data: [wp(`${system}-A1`), wp(`${system}-A2`, ["MARKETPLACE"]), wp(`${system}-A3`, ["SHIPYARD"])] } as never),
    );
    vi.spyOn(fleetService, "orbit").mockResolvedValue({});
    vi.spyOn(fleetService, "navigate").mockResolvedValue({});
  });

  const openDialog = async (...symbols: string[]) => {
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(getShipTasks()).toHaveBeenCalled(); });
    for (const s of symbols) tick(s);
    fireEvent.click(btn(/^Set course…/));
    await screen.findByRole("dialog");
  };
  const choose = async (name: RegExp) => { fireEvent.click(await dialog().findByRole("button", { name })); };

  it("offers the systems with the most ships that can fly first, then the most ships, then by symbol", async () => {
    fleet = [
      ship("A-1", "X1-A", "IN_TRANSIT"), ship("A-2", "X1-A", "IN_TRANSIT"), ship("A-3", "X1-A", "IN_TRANSIT"),
      ship("B-1", "X1-B", "DOCKED", "X1-B-A1"), ship("B-2", "X1-B", "IN_ORBIT", "X1-B-A1"),
      ship("D-1", "X1-D", "DOCKED", "X1-D-A1"), ship("C-1", "X1-C", "DOCKED", "X1-C-A1"),
    ];
    await openDialog("A-1", "A-2", "A-3", "B-1", "B-2", "C-1", "D-1");
    const systems = dialog().getByRole("group", { name: "System" });
    expect(within(systems).getAllByRole("button").map((b) => b.textContent)).toEqual(["X1-B 2", "X1-C 1", "X1-D 1", "X1-A 3"]);
    expect(dialog().getByRole("heading", { name: "Set course in X1-B" })).toBeTruthy();
  });

  it("sends nothing on opening the dialog or choosing a destination, and reads the waypoints once per system", async () => {
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    await flush();
    expect(orbit()).not.toHaveBeenCalled();
    expect(navigate()).not.toHaveBeenCalled();
    expect(waypointsOf()).toHaveBeenCalledTimes(1);
    // Store only: no token, so a miss is a 401 and never reaches the game.
    expect(waypointsOf()).toHaveBeenCalledWith("X1-A");
  });

  it("reads no waypoints on tick, untick or a filter change", async () => {
    mount();
    await screen.findByRole("table");
    tick("S-1");
    tick("S-1");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown ships" }));
    await flush();
    expect(waypointsOf()).not.toHaveBeenCalled();
  });

  it("a docked ship leaves the dock first (orbit, then navigate), a ship in orbit only navigates", async () => {
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    fireEvent.click(dialog().getByRole("button", { name: "Set course (2)" }));
    expect(await screen.findByText("2 done, 0 failed")).toBeTruthy();
    expect(orbit().mock.calls.map((c) => c[0])).toEqual(["S-1"]);
    expect(navigate().mock.calls.map((c) => [c[0], c[1]])).toEqual([["S-1", "X1-A-A2"], ["S-2", "X1-A-A2"]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names a ship in another system and one in transit as left out and sends them nothing", async () => {
    await openDialog("S-1", "S-3", "S-4");
    const d = dialog();
    expect(d.getByText(/S-3.*in another system/)).toBeTruthy();
    expect(d.getByText(/S-4.*in transit/)).toBeTruthy();
    await choose(/^A2/);
    fireEvent.click(d.getByRole("button", { name: "Set course (1)" }));
    await screen.findByText("1 done, 0 failed");
    expect(navigate().mock.calls.map((c) => c[0])).toEqual(["S-1"]);
  });

  it("names a ship already at the chosen waypoint as left out", async () => {
    fleet = [ship("S-1", "X1-A", "DOCKED"), ship("S-2", "X1-A", "IN_ORBIT", "X1-A-A3")];
    await openDialog("S-1", "S-2");
    await choose(/^A1/);
    expect(dialog().getByText(/S-1.*already at X1-A-A1/)).toBeTruthy();
    expect(dialog().getByRole("button", { name: "Set course (1)" })).toBeTruthy();
  });

  it("a failed orbit sends no navigate for that ship, the others go on", async () => {
    orbit().mockRejectedValue(new Error("no orbit"));
    fleet = [ship("S-1", "X1-A", "DOCKED"), ship("S-2", "X1-A", "IN_ORBIT")];
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    fireEvent.click(dialog().getByRole("button", { name: "Set course (2)" }));
    expect(await screen.findByText("1 done, 1 failed")).toBeTruthy();
    expect(navigate().mock.calls.map((c) => c[0])).toEqual(["S-2"]);
    expect(pushAlert).toHaveBeenCalledTimes(1);
    expect((pushAlert.mock.calls[0] as unknown as [string])[0]).toContain("S-1");
  });

  it("refreshes the ships once (they carry cargo and cooldown), never the tasks", async () => {
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    fireEvent.click(dialog().getByRole("button", { name: "Set course (2)" }));
    await screen.findByText("2 done, 0 failed");
    await waitFor(() => { expect(vi.spyOn(agentService, "getShips")).toHaveBeenCalledTimes(2); });
    expect(getShipTasks()).toHaveBeenCalledTimes(1);
  });

  it("every orbit failing: no navigate, still exactly one refresh of the ships, none of the tasks", async () => {
    orbit().mockRejectedValue(new Error("no orbit"));
    fleet = [ship("S-1", "X1-A", "DOCKED"), ship("S-2", "X1-A", "DOCKED")];
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    fireEvent.click(dialog().getByRole("button", { name: "Set course (2)" }));
    expect(await screen.findByText("0 done, 2 failed")).toBeTruthy();
    await waitFor(() => { expect(vi.spyOn(agentService, "getShips")).toHaveBeenCalledTimes(2); });
    expect(navigate()).not.toHaveBeenCalled();
    expect(getShipTasks()).toHaveBeenCalledTimes(1);
  });

  it("an offline pause does not hold the course writes back either", async () => {
    await openDialog("S-2");
    await choose(/^A2/);
    onlineManager.setOnline(false);
    try {
      fireEvent.click(dialog().getByRole("button", { name: "Set course (1)" }));
      await waitFor(() => { expect(navigate()).toHaveBeenCalledTimes(1); }, { timeout: 1500 });
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("takes orbitFirst from the ship's state at its turn: docked at the press but in orbit by then, no orbit", async () => {
    let release: () => void = () => undefined;
    navigate().mockImplementationOnce(() => new Promise((resolve) => { release = () => { resolve({}); }; }));
    fleet = [ship("S-1", "X1-A", "DOCKED"), ship("S-2", "X1-A", "DOCKED")];
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    fireEvent.click(dialog().getByRole("button", { name: "Set course (2)" }));
    await waitFor(() => { expect(navigate()).toHaveBeenCalledTimes(1); });
    act(() => { client.setQueryData<Ship[]>(queryKeys.ships(), (prev) => (prev ?? []).map((s) => (s.symbol === "S-2" ? ship("S-2", "X1-A", "IN_ORBIT") : s))); });
    await act(async () => { release(); await Promise.resolve(); });
    await screen.findByText("2 done, 0 failed");
    expect(orbit().mock.calls.map((c) => c[0])).toEqual(["S-1"]);
    expect(navigate().mock.calls.map((c) => c[0])).toEqual(["S-1", "S-2"]);
  });

  it("takes orbitFirst from the ship's state at its turn: in orbit at the press but docked by then, orbit then navigate", async () => {
    let release: () => void = () => undefined;
    navigate().mockImplementationOnce(() => new Promise((resolve) => { release = () => { resolve({}); }; }));
    fleet = [ship("S-1", "X1-A", "IN_ORBIT"), ship("S-2", "X1-A", "IN_ORBIT")];
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    fireEvent.click(dialog().getByRole("button", { name: "Set course (2)" }));
    await waitFor(() => { expect(navigate()).toHaveBeenCalledTimes(1); });
    act(() => { client.setQueryData<Ship[]>(queryKeys.ships(), (prev) => (prev ?? []).map((s) => (s.symbol === "S-2" ? ship("S-2", "X1-A", "DOCKED") : s))); });
    await act(async () => { release(); await Promise.resolve(); });
    await screen.findByText("2 done, 0 failed");
    expect(orbit().mock.calls.map((c) => c[0])).toEqual(["S-2"]);
    expect(navigate().mock.calls.map((c) => c[0])).toEqual(["S-1", "S-2"]);
  });

  it("keeps the system it opened on while the poll moves ships, and drops a ship that left it", async () => {
    await openDialog("S-1", "S-2", "S-3");
    await dialog().findByRole("button", { name: /^A2/ });
    // Poll: S-1 and S-2 are now in X1-B, which would hold most ticked ships.
    fleet = [ship("S-1", "X1-B", "DOCKED", "X1-B-A1"), ship("S-2", "X1-B", "IN_ORBIT", "X1-B-A1"), ship("S-3", "X1-B", "DOCKED", "X1-B-A1"), ship("S-4", "X1-A", "IN_TRANSIT")];
    await act(() => client.invalidateQueries({ queryKey: queryKeys.ships() }));
    await waitFor(() => { expect(dialog().getByText(/S-1.*in another system/)).toBeTruthy(); });
    expect(waypointsOf()).toHaveBeenCalledTimes(1);
    expect(waypointsOf()).not.toHaveBeenCalledWith("X1-B");
  });

  it("a ship whose cached position changed while the batch worked on an earlier ship gets no write", async () => {
    let release: () => void = () => undefined;
    navigate().mockImplementationOnce(() => new Promise((resolve) => { release = () => { resolve({}); }; }));
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    fireEvent.click(dialog().getByRole("button", { name: "Set course (2)" }));
    await waitFor(() => { expect(navigate()).toHaveBeenCalledTimes(1); });
    act(() => { client.setQueryData<Ship[]>(queryKeys.ships(), (prev) => (prev ?? []).map((s) => (s.symbol === "S-2" ? ship("S-2", "X1-A", "IN_TRANSIT") : s))); });
    await act(async () => { release(); await Promise.resolve(); });
    await screen.findByText("1 done, 1 failed");
    expect(navigate()).toHaveBeenCalledTimes(1);
    expect((pushAlert.mock.calls[0] as unknown as [string])[0]).toContain("S-2");
  });

  it("a ship with a hand action in flight is left out in the dialog and skipped at its turn", async () => {
    let release: () => void = () => undefined;
    navigate().mockImplementationOnce(() => new Promise((resolve) => { release = () => { resolve({}); }; }));
    await openDialog("S-1", "S-2");
    await choose(/^A2/);
    fireEvent.click(dialog().getByRole("button", { name: "Set course (2)" }));
    await waitFor(() => { expect(navigate()).toHaveBeenCalledTimes(1); });
    // A hand action on S-2 starts while the batch waits on S-1 (built by hand: the panels are locked, which is the point).
    void client.getMutationCache().build(client, { mutationKey: queryKeys.shipAction("S-2"), mutationFn: () => new Promise(() => undefined) }).execute({});
    await act(async () => { release(); await Promise.resolve(); });
    await screen.findByText("1 done, 1 failed");
    expect(navigate()).toHaveBeenCalledTimes(1);
  });

  it("confirm is disabled until a destination is chosen, without fleet:control and while a batch runs", async () => {
    mount(operator({ can: () => false }));
    await screen.findByRole("table");
    await waitFor(() => { expect(getShipTasks()).toHaveBeenCalled(); });
    tick("S-1");
    expect(btn(/^Set course…/).disabled).toBe(true);
    expect(btn(/^Set course…/).title).toBe(NO_CONTROL_SCOPE_REASON);
  });

  it("confirm waits for a destination", async () => {
    await openDialog("S-1");
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: /^Set course/ }).disabled).toBe(true);
    await choose(/^A2/);
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Set course (1)" }).disabled).toBe(false);
  });

  it("Cancel closes the dialog and sends nothing", async () => {
    await openDialog("S-1");
    fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));
    await flush();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(navigate()).not.toHaveBeenCalled();
  });
});
