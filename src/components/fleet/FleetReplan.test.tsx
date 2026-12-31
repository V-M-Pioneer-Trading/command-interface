import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { NO_CONTROL_SCOPE_REASON, OperatorContext, type Operator } from "../../context/OperatorContext";
import { shipEarnings } from "../../testing/earnings";
import { agentService, type Ship } from "../../api/agentService";
import { automationService, type ShipEvaluation, type ShipTask } from "../../api/automationService";
import { ManualControlButton } from "../ship/ManualControlButton";
import { PinMark } from "../ship/PinMark";
import { FleetSection } from "./FleetSection";

const operator = (extra: Partial<Operator> = {}): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: () => true,
  ...extra,
});

const ship = (symbol: string) =>
  ({
    symbol,
    frame: { symbol: "FRAME_PROBE" },
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-A1", status: "DOCKED", route: { destination: { symbol: "X1-A-Z9" } } },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 0, capacity: 40 },
  }) as Ship;

const row = (manual: boolean, pinnedKind: ShipTask["pinnedKind"] = null, unable: ShipTask["unable"] = []) =>
  ({ taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-B1", contractId: null, manual, pinnedKind, unable }) as Partial<ShipTask>;

let tasks: Record<string, Partial<ShipTask>>;
const pushAlert = vi.fn(() => 1);
let client: QueryClient;

const tree = (op: Operator) => (
  <QueryClientProvider client={client}>
    <AlertContext.Provider value={{ alerts: [], pushAlert, dismiss: vi.fn() }}>
      <OperatorContext.Provider value={op}>
        <FleetSection />
        <ManualControlButton symbol="S-1" />
        <PinMark symbol="S-1" />
      </OperatorContext.Provider>
    </AlertContext.Provider>
  </QueryClientProvider>
);
const mount = (op = operator()) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(tree(op));
};

const getShipTasks = () => vi.spyOn(automationService, "getShipTasks");
const getEvaluation = () => vi.spyOn(automationService, "getEvaluation");
const pinShip = () => vi.spyOn(automationService, "pinShip");
const unpinShip = () => vi.spyOn(automationService, "unpinShip");

const protoDialog = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
beforeEach(() => {
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  protoDialog.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  protoDialog.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  pushAlert.mockClear();
  tasks = { "S-1": row(false), "S-2": row(false, "scout"), "S-3": row(true) };
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve([ship("S-1"), ship("S-2"), ship("S-3")]));
  vi.spyOn(automationService, "getStatus").mockResolvedValue({ mode: "shadow", status: "armed" });
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() =>
    Promise.resolve(Object.entries(tasks).map(([shipSymbol, t]) => ({ ...t, shipSymbol }) as ShipTask)),
  );
  vi.spyOn(automationService, "pinShip").mockResolvedValue({} as never);
  vi.spyOn(automationService, "unpinShip").mockImplementation((s) => {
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
const btn = (name: RegExp | string) => screen.getByRole<HTMLButtonElement>("button", { name });
/** The pin words are on the card of the picked ship (meta#405); its row says "pinned". */
const pickRow = (symbol: string) => { fireEvent.click(btn(symbol)); };
const rowText = (symbol: string) => btn(symbol).closest("tr")?.textContent;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
const ready = async () => { await screen.findByRole("table"); await waitFor(() => { expect(getShipTasks()).toHaveBeenCalled(); }); await screen.findByText("Mining 2"); };
const openDialog = async (...symbols: string[]) => {
  mount();
  await ready();
  for (const s of symbols) tick(s);
  fireEvent.click(btn(/^Replan these…/));
  return within(await screen.findByRole("dialog", { hidden: true }));
};

const evaluation = (extra: Partial<ShipEvaluation>): ShipEvaluation => ({
  shipSymbol: "S-1",
  status: "evaluated",
  pinnedKind: null,
  unable: [],
  current: { kind: "mining", target: "X1-A-B1", creditsPerHour: 120 },
  options: [
    { kind: "mining", target: "X1-A-B1", creditsPerHour: 120, differencePercent: 0 },
    { kind: "scout", target: "X1-A-M1", creditsPerHour: 100, differencePercent: 16.7 },
  ],
  ...extra,
});

describe("the Replan these button", () => {
  it("shows only with an autopilot ship ticked", async () => {
    mount();
    await ready();
    tick("S-3");
    expect(screen.queryByRole("button", { name: /Replan these/ })).toBeNull();
    tick("S-1");
    expect(btn("Replan these… (1)")).toBeTruthy();
  });

  it("opens without fleet:control: Evaluate is a public read, only Apply is a control", async () => {
    mount(operator({ can: () => false }));
    await ready();
    tick("S-1");
    expect(btn(/Replan these/).disabled).toBe(false);
    fireEvent.click(btn(/Replan these/));
    const dialog = within(await screen.findByRole("dialog", { hidden: true }));
    expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Evaluate" }).disabled).toBe(false);
  });

  it("is disabled while a batch runs", async () => {
    let release: () => void = () => undefined;
    pinShip().mockImplementation(() => new Promise((resolve) => { release = () => { resolve({} as never); }; }));
    const dialog = await openDialog("S-1");
    fireEvent.click(dialog.getByRole("radio", { name: "Mining" }));
    fireEvent.click(dialog.getByRole("button", { name: /^Apply/ }));
    await waitFor(() => { expect(btn(/Replan these/).disabled).toBe(true); });
    expect(btn(/Replan these/).title).toBe("Another action is running");
    release();
  });
});

describe("the dialog", () => {
  it("offers Mining, Contract, Scout and leaving it to the autopilot, never Trade", async () => {
    const dialog = await openDialog("S-1");
    expect(dialog.getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual([
      "Mining", "Contract", "Scout", "Leave it to the autopilot",
    ]);
    expect(screen.queryByText(/Trade/)).toBeNull();
  });

  it("sends nothing before Evaluate, then ONE read with the frozen autopilot symbols and no token", async () => {
    const read = getEvaluation().mockResolvedValue([
      evaluation({}),
      evaluation({ shipSymbol: "S-2", status: "manual", options: [], current: null }),
    ]);
    const dialog = await openDialog("S-1", "S-2", "S-3");
    await flush();
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Evaluate" }));
    await dialog.findByText(/Already on the best work/);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(["S-1", "S-2"]);
    expect(dialog.getByText(/Now: Mining, 120 credits\/h/)).toBeTruthy();
    expect(dialog.getByText(/Best: Mining X1-A-B1, 120 credits\/h/)).toBeTruthy();
    expect(dialog.getByText(/Close: Scout 100 credits\/h \(16.7% less\)/)).toBeTruthy();
    expect(dialog.getByText("In manual control, not evaluated")).toBeTruthy();
    expect(pinShip()).not.toHaveBeenCalled();
    expect(unpinShip()).not.toHaveBeenCalled();
  });

  it("compares credits per hour, not kinds: same kind on a poorer target is not the best work, a richer current is", async () => {
    getEvaluation().mockResolvedValue([
      evaluation({ shipSymbol: "S-1", current: { kind: "mining", target: "X1-A-B2", creditsPerHour: 40 } }),
      evaluation({ shipSymbol: "S-2", current: { kind: "contract", target: "c1", creditsPerHour: 500 } }),
    ]);
    const dialog = await openDialog("S-1", "S-2");
    fireEvent.click(dialog.getByRole("button", { name: "Evaluate" }));
    await dialog.findByText("Would earn more");
    expect(dialog.getByText("Already on the best work")).toBeTruthy();
  });

  it("says not scored, and no verdict, when the current estimate is null", async () => {
    getEvaluation().mockResolvedValue([evaluation({ current: { kind: "mining", target: "X1-A-B1", creditsPerHour: null } })]);
    const dialog = await openDialog("S-1");
    fireEvent.click(dialog.getByRole("button", { name: "Evaluate" }));
    await dialog.findByText(/Now: Mining, not scored/);
    expect(dialog.queryByText(/earns nothing|Already on the best work|Would earn more/)).toBeNull();
  });

  it("words the other statuses, a better option and a ship with no task", async () => {
    getEvaluation().mockResolvedValue([
      evaluation({ shipSymbol: "S-1", current: null }),
      evaluation({ shipSymbol: "S-2", status: "unknown-ship", options: [], current: null }),
      evaluation({ shipSymbol: "S-3", status: "system-not-charted", options: [], current: null }),
    ]);
    const dialog = await openDialog("S-1", "S-2");
    fireEvent.click(dialog.getByRole("button", { name: "Evaluate" }));
    await dialog.findByText("Not in the stored copy");
    expect(dialog.getByText("Now: idle pool")).toBeTruthy();
    expect(dialog.getByText("No map of this system yet")).toBeTruthy();
  });

  it("says why a ship cannot take a kind, pinned or not, manual ships too", async () => {
    getEvaluation().mockResolvedValue([
      evaluation({ shipSymbol: "S-1", unable: [{ kind: "contract", reason: "cannot haul: no cargo hold" }] }),
      evaluation({ shipSymbol: "S-2", pinnedKind: "mining", unable: [{ kind: "mining", reason: "cannot mine: no mining mount" }], options: [], current: null }),
      evaluation({ shipSymbol: "S-3", status: "manual", options: [], current: null, unable: [{ kind: "scout", reason: "cannot scout: no sensors" }] }),
    ]);
    const dialog = await openDialog("S-1", "S-2");
    fireEvent.click(dialog.getByRole("button", { name: "Evaluate" }));
    await dialog.findByText("Contract: cannot haul: no cargo hold");
    expect(dialog.getByText("Pinned to mining, cannot mine: no mining mount")).toBeTruthy();
    expect(dialog.getByText("Scout: cannot scout: no sensors")).toBeTruthy();
    expect(dialog.getAllByRole<HTMLInputElement>("radio").every((r) => !r.disabled)).toBe(true);
  });

  it("shows a failed evaluation as an alert and stays usable", async () => {
    getEvaluation().mockRejectedValue(new Error("down"));
    const dialog = await openDialog("S-1");
    fireEvent.click(dialog.getByRole("button", { name: "Evaluate" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("down");
    expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Evaluate" }).disabled).toBe(false);
    expect(pinShip()).not.toHaveBeenCalled();
  });

  it("Evaluate still reads once fleet:control is gone, and Apply is disabled with the reason", async () => {
    const read = getEvaluation().mockResolvedValue([]);
    const view = mount();
    await ready();
    tick("S-1");
    fireEvent.click(btn(/^Replan these…/));
    const dialog = within(await screen.findByRole("dialog", { hidden: true }));
    view.rerender(tree(operator({ can: () => false })));
    const evaluate = dialog.getByRole<HTMLButtonElement>("button", { name: "Evaluate" });
    expect(evaluate.disabled).toBe(false);
    fireEvent.click(evaluate);
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog.getByRole("radio", { name: "Scout" }));
    const apply = dialog.getByRole<HTMLButtonElement>("button", { name: /^Apply/ });
    expect(apply.disabled).toBe(true);
    expect(apply.title).toBe(NO_CONTROL_SCOPE_REASON);
  });
});

describe("Move to", () => {
  it("pins every ticked autopilot ship, one write each in order, one shipTasks read after, nothing else", async () => {
    const order: string[] = [];
    pinShip().mockImplementation((s) => { order.push(s); return Promise.resolve({} as never); });
    const tasksRead = getShipTasks();
    const dialog = await openDialog("S-1", "S-2", "S-3");
    await flush();
    const before = tasksRead.mock.calls.length;
    const shipsRead = vi.mocked(agentService.getShips).mock.calls.length;
    fireEvent.click(dialog.getByRole("radio", { name: "Scout" }));
    fireEvent.click(dialog.getByRole("button", { name: "Apply (2)" }));
    await waitFor(() => { expect(screen.getByRole("status").textContent).toBe("2 done, 0 failed"); });
    expect(order).toEqual(["S-1", "S-2"]);
    expect(pinShip()).toHaveBeenCalledWith("S-1", "scout", "t");
    await waitFor(() => { expect(tasksRead.mock.calls.length).toBe(before + 1); });
    expect(vi.mocked(agentService.getShips).mock.calls.length).toBe(shipsRead);
  });

  it("goes on after one ship fails and names it", async () => {
    pinShip().mockImplementation((s) => (s === "S-1" ? Promise.reject(new Error("nope")) : Promise.resolve({} as never)));
    const dialog = await openDialog("S-1", "S-2");
    fireEvent.click(dialog.getByRole("radio", { name: "Contract" }));
    fireEvent.click(dialog.getByRole("button", { name: "Apply (2)" }));
    await waitFor(() => { expect(screen.getByRole("status").textContent).toBe("1 done, 1 failed"); });
    expect(pinShip()).toHaveBeenCalledTimes(2);
    expect(pushAlert).toHaveBeenCalledWith("Move to failed: S-1 (nope)", { sticky: true });
  });

  it("a refused pin (409) names the ship and the reason, and the others still apply", async () => {
    pinShip().mockImplementation((s) => (s === "S-1" ? Promise.reject(new Error("cannot mine: no mining mount")) : Promise.resolve({} as never)));
    const dialog = await openDialog("S-1", "S-2");
    fireEvent.click(dialog.getByRole("radio", { name: "Mining" }));
    fireEvent.click(dialog.getByRole("button", { name: "Apply (2)" }));
    await waitFor(() => { expect(screen.getByRole("status").textContent).toBe("1 done, 1 failed"); });
    expect(pinShip()).toHaveBeenCalledTimes(2);
    expect(pushAlert).toHaveBeenCalledWith("Move to failed: S-1 (cannot mine: no mining mount)", { sticky: true });
  });

  it("Leave it to the autopilot releases only ships with a pin", async () => {
    const dialog = await openDialog("S-1", "S-2");
    fireEvent.click(dialog.getByRole("radio", { name: "Leave it to the autopilot" }));
    fireEvent.click(dialog.getByRole("button", { name: "Apply (1)" }));
    await waitFor(() => { expect(screen.getByRole("status").textContent).toBe("1 done, 0 failed"); });
    expect(unpinShip()).toHaveBeenCalledTimes(1);
    expect(unpinShip()).toHaveBeenCalledWith("S-2", "t");
  });

  it("still releases a pinned ship that left the filter while the dialog was open", async () => {
    mount();
    await ready();
    tick("S-2");
    tick("S-1");
    fireEvent.click(btn(/^Replan these…/));
    const dialog = within(await screen.findByRole("dialog", { hidden: true }));
    // The filter changes while the dialog is open: both ticked ships leave the list.
    fireEvent.click(btn(/Manual 1/));
    await waitFor(() => { expect(screen.queryByRole("checkbox", { name: "Select S-2" })).toBeNull(); });
    fireEvent.click(dialog.getByRole("radio", { name: "Leave it to the autopilot" }));
    fireEvent.click(dialog.getByRole("button", { name: "Apply (1)" }));
    await waitFor(() => { expect(unpinShip()).toHaveBeenCalledWith("S-2", "t"); });
  });

  it("a second press while the batch runs sends nothing", async () => {
    let release: () => void = () => undefined;
    pinShip().mockImplementation(() => new Promise((resolve) => { release = () => { resolve({} as never); }; }));
    const dialog = await openDialog("S-1");
    fireEvent.click(dialog.getByRole("radio", { name: "Mining" }));
    const apply = dialog.getByRole("button", { name: /^Apply/ });
    fireEvent.click(apply);
    fireEvent.click(apply);
    await flush();
    expect(pinShip()).toHaveBeenCalledTimes(1);
    release();
  });
});

describe("the pin mark", () => {
  it("shows Pinned to <kind> on the Fleet row and the ship panel, never waiting", async () => {
    mount();
    await ready();
    pickRow("S-2");
    await screen.findAllByText("Pinned to Scout");
    expect(rowText("S-2")).toContain("pinned");
    expect(document.body.textContent).not.toMatch(/waiting/i);
    pickRow("S-1");
    tasks["S-1"] = row(false, "mining");
    void client.invalidateQueries();
    await screen.findAllByText("Pinned to Mining");
    expect(screen.getAllByText("Pinned to Mining")).toHaveLength(2);
  });

  it("says the pin applies after back to autopilot for a manual ship", async () => {
    tasks["S-3"] = row(true, "contract");
    mount();
    await ready();
    pickRow("S-3");
    await screen.findByText("Pinned to Contract (applies after back to autopilot)");
    expect(rowText("S-3")).toContain("pinned");
  });

  it("says why a pinned ship cannot do its kind, on the Fleet row and the ship panel, manual ships too (meta#355)", async () => {
    const noMount = [{ kind: "mining", reason: "cannot mine: no mining mount" }] as const;
    tasks["S-1"] = row(false, "mining", [...noMount]);
    tasks["S-3"] = row(true, "mining", [...noMount]);
    mount();
    await ready();
    pickRow("S-1");
    await waitFor(() => { expect(screen.getAllByText("Pinned to mining, cannot mine: no mining mount")).toHaveLength(2); });
    expect(rowText("S-1")).toContain("pinned");
    pickRow("S-3");
    await screen.findByText("Pinned to mining, cannot mine: no mining mount (applies after back to autopilot)");
    expect(screen.queryByText("Pinned to Mining")).toBeNull();
  });

  it("an unable entry for another kind keeps today's text (meta#355)", async () => {
    tasks["S-1"] = row(false, "mining", [{ kind: "scout", reason: "cannot scout: no sensors" }]);
    mount();
    await ready();
    pickRow("S-1");
    expect((await screen.findAllByText("Pinned to Mining")).length).toBe(2);
  });

  it("Release sends one unpin, re-reads only the task read and is disabled without scope", async () => {
    tasks["S-1"] = row(false, "mining");
    mount();
    await ready();
    await screen.findAllByText("Pinned to Mining");
    const tasksRead = getShipTasks();
    const before = tasksRead.mock.calls.length;
    fireEvent.click(btn("Release"));
    await waitFor(() => { expect(unpinShip()).toHaveBeenCalledWith("S-1", "t"); });
    await waitFor(() => { expect(tasksRead.mock.calls.length).toBe(before + 1); });
    expect(unpinShip()).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Pinned to Mining")).toBeNull();
    cleanup();
    tasks["S-1"] = row(false, "mining");
    mount(operator({ can: () => false }));
    await ready();
    await screen.findAllByText("Pinned to Mining");
    expect(btn("Release").disabled).toBe(true);
    expect(btn("Release").title).toBe(NO_CONTROL_SCOPE_REASON);
  });
});
