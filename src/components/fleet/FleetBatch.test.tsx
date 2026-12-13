import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { NO_CONTROL_SCOPE_REASON, OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Ship } from "../../api/agentService";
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
    expect(region.getByText("3 ticked")).toBeTruthy();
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
    expect(screen.getByText("1 ticked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Take manual control/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Back to autopilot/ })).toBeNull();
  });

  it("sends nothing on a tick, the header tick or a filter change", async () => {
    mount();
    await ready();
    tick("S-1");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown ships" }));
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
    expect(screen.getByText("3 ticked")).toBeTruthy();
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
    expect(screen.getByText("2 ticked")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("group", { name: "Kind of work" })).getByRole("button", { name: /Manual/ }));
    expect(screen.getByText("1 ticked")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("group", { name: "Kind of work" })).getByRole("button", { name: /^All/ }));
    expect(screen.getByText("1 ticked")).toBeTruthy();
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
    expect(take()).not.toHaveBeenCalled();
  });
});
