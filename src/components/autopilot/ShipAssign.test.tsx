import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { automationService, type AutopilotSnapshot, type ShipEvaluation, type ShipTask } from "../../api/automationService";
import { ApiError } from "../../api/client";
import { LOG_IN_REASON, NO_CONTROL_SCOPE_REASON, OperatorContext, SCOPE_FLEET_CONTROL, type Operator } from "../../context/OperatorContext";
import { queryKeys } from "../../hooks/queryKeys";
import { ShipAssign } from "./ShipAssign";
import { REFUSAL_WORDS } from "./assignWords";

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (s) => s === SCOPE_FLEET_CONTROL,
};
const visitor: Operator = { ...operator, isSignedIn: false, can: () => false };
const noScope: Operator = { ...operator, can: () => false };
const SHADOW: AutopilotSnapshot = { status: "armed", mode: "shadow" };

const evaluation = (over: Partial<ShipEvaluation> = {}): ShipEvaluation => ({
  shipSymbol: "S-1",
  status: "evaluated",
  pinnedKind: null,
  current: null,
  stamp: "7",
  proposal: { kind: "mining", target: "X1-A-B1" },
  options: [
    { kind: "mining", target: "X1-A-B1", creditsPerHour: 300, differencePercent: 0 },
    { kind: "scout", target: "X1-A-M5", creditsPerHour: 200, differencePercent: 33 },
  ],
  offOptions: [{ kind: "contract", target: "C1", creditsPerHour: 100 }],
  unable: [],
  ...over,
});
const task = (over: Partial<ShipTask>) =>
  ({ shipSymbol: "S-1", taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-B1", contractId: null, cycleId: "c-1", manual: false, ...over }) as ShipTask;

let tasks: ShipTask[];
let snapshot: AutopilotSnapshot;
let client: QueryClient;

const spies = () => ({
  read: vi.spyOn(automationService, "getEvaluation"),
  press: vi.spyOn(automationService, "confirmCycle"),
  events: vi.spyOn(automationService, "getEvents"),
});
let api: ReturnType<typeof spies>;

beforeEach(() => {
  tasks = [];
  snapshot = SHADOW;
  vi.spyOn(automationService, "getStatus").mockImplementation(() => Promise.resolve(snapshot));
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() => Promise.resolve(tasks));
  api = spies();
  api.read.mockResolvedValue([evaluation()]);
  api.press.mockResolvedValue({ task: task({}) });
  api.events.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tree = (symbol: string, op: Operator, list: boolean) => (
  <QueryClientProvider client={client}>
    <OperatorContext.Provider value={op}>
      <ShipAssign symbol={symbol} list={list} />
    </OperatorContext.Provider>
  </QueryClientProvider>
);
function mount(op: Operator = operator, list = true) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(tree("S-1", op, list));
  return { show: (symbol: string) => { view.rerender(tree(symbol, op, list)); } };
}
const pause = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)));
const assign = () => screen.findByRole<HTMLButtonElement>("button", { name: "Assign" });
const why = () => screen.getByRole("button", { name: "Why this and not something else?" });
const poll = () => act(() => client.refetchQueries({ queryKey: queryKeys.shipTasks() }));

describe("ShipAssign: the one evaluation read", () => {
  it("reads once on open, shares it with the Why list, and sends nothing until a press", async () => {
    mount();
    await assign();
    expect(api.read.mock.calls).toEqual([[["S-1"]]]);
    fireEvent.click(why());
    expect(screen.getByRole("button", { name: /^Assign instead: .*X1-A-M5/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Assign instead: .*C1/ })).toBeTruthy();
    expect(screen.getByText(/C1.*off/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Assign instead: .*X1-A-B1/ })).toBeNull();
    await pause();
    expect(api.read).toHaveBeenCalledTimes(1);
    expect(api.press).not.toHaveBeenCalled();
  });

  it("picking ships quickly reads only for the one that stays open", async () => {
    const view = mount();
    await pause(50);
    view.show("S-2");
    await pause(50);
    view.show("S-3");
    await vi.waitFor(() => { expect(api.read).toHaveBeenCalled(); });
    await pause(400);
    expect(api.read.mock.calls).toEqual([[["S-3"]]]);
  });

  it.each([
    ["a visitor", visitor, LOG_IN_REASON],
    ["no fleet:control", noScope, NO_CONTROL_SCOPE_REASON],
  ])("%s: no read, the button disabled with the reason", async (_name, op, reason) => {
    mount(op);
    const button = await assign();
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(reason);
    fireEvent.click(button);
    await pause(400);
    expect(api.read).not.toHaveBeenCalled();
    expect(api.press).not.toHaveBeenCalled();
  });

  it.each([
    ["Live", { status: "armed", mode: "live" }],
    ["paused", { status: "paused", mode: "shadow" }],
    ["disarmed", { status: "disarmed", mode: null }],
    ["aborted", { status: "aborted", mode: null }],
  ] as const)("%s: no read, no button", async (_name, state) => {
    snapshot = state;
    mount();
    await pause(400);
    expect(api.read).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /^Assign/ })).toBeNull();
  });

  it("a manual ship: no read, no button", async () => {
    tasks = [task({ manual: true })];
    mount();
    await pause(400);
    expect(api.read).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /^Assign/ })).toBeNull();
  });

  it("says it is reading, then says it failed, with no button", async () => {
    let fail: (e: Error) => void = () => undefined;
    api.read.mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    mount();
    await screen.findByText("Reading the proposal…");
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
    await vi.waitFor(() => { expect(api.read).toHaveBeenCalled(); });
    await act(() => { fail(new ApiError(502, "a store did not answer")); return Promise.resolve(); });
    await vi.waitFor(() => { expect(screen.getByRole("alert").textContent).toBe("The proposal could not be read: a store did not answer"); });
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
  });

  it("no proposal: says so, no button", async () => {
    api.read.mockResolvedValue([evaluation({ proposal: null })]);
    mount();
    await screen.findByText("Nothing to assign now.");
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
  });
});

describe("ShipAssign: a construction proposal", () => {
  const construction = (market: string | null, estimatedCost: number) =>
    evaluation({ proposal: { kind: "construction", target: "X1-A-I1", construction: { tradeSymbol: "IRON_ORE", market, units: 40, estimatedCost } } });

  it("names units, good, seller and cost, and the press sends the kind", async () => {
    api.read.mockResolvedValue([construction("X1-A-M1", 1200)]);
    mount();
    const button = await assign();
    expect(screen.getByText(/^Proposal:/).textContent).toMatch(/^Proposal: Construction X1-A-I1 · bring 40 IRON_ORE from X1-A-M1 · about 1[.,]200 credits$/);
    fireEvent.click(button);
    await vi.waitFor(() => { expect(api.press).toHaveBeenCalledWith("S-1", { kind: "construction", target: "X1-A-I1", proposal: true, stamp: "7" }, "t"); });
  });

  it("the why list says the proposal is not one of the scored options", async () => {
    api.read.mockResolvedValue([construction("X1-A-M1", 1200)]);
    mount();
    await assign();
    fireEvent.click(why());
    expect(screen.getByText("Proposed: construction. The number of ships set on the site decides it, not credits per hour.")).toBeTruthy();
  });

  it("says the units are aboard where there is nothing to buy", async () => {
    api.read.mockResolvedValue([construction(null, 0)]);
    mount();
    await assign();
    expect(screen.getByText(/^Proposal:/).textContent).toBe("Proposal: Construction X1-A-I1 · bring the 40 IRON_ORE aboard");
  });
});

describe("ShipAssign: the press", () => {
  it("one press is one call with the stamp as read, no dialog; a double press sends one", async () => {
    mount();
    const button = await assign();
    act(() => { button.click(); button.click(); });
    await vi.waitFor(() => { expect(api.press).toHaveBeenCalled(); });
    await pause();
    expect(api.press.mock.calls).toEqual([["S-1", { kind: "mining", target: "X1-A-B1", proposal: true, stamp: "7" }, "t"]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Assign instead sends that option, not as the proposal", async () => {
    mount();
    await assign();
    fireEvent.click(why());
    fireEvent.click(screen.getByRole("button", { name: /^Assign instead: .*C1/ }));
    await vi.waitFor(() => { expect(api.press).toHaveBeenCalledWith("S-1", { kind: "contract", target: "C1", proposal: false, stamp: "7" }, "t"); });
  });

  it.each(Object.entries(REFUSAL_WORDS))("refused %s: says it in words and reads the proposal again", async (code, words) => {
    api.press.mockRejectedValue(new ApiError(409, code));
    mount();
    fireEvent.click(await assign());
    await vi.waitFor(() => { expect(screen.getByRole("alert").textContent).toBe(words); });
    await vi.waitFor(() => { expect(api.read).toHaveBeenCalledTimes(2); });
  });

  it("another failure shows its message and reads nothing again", async () => {
    api.press.mockRejectedValue(new ApiError(503, "the database is busy"));
    mount();
    fireEvent.click(await assign());
    await vi.waitFor(() => { expect(screen.getByRole("alert").textContent).toBe("the database is busy"); });
    await pause();
    expect(api.read).toHaveBeenCalledTimes(1);
  });

  it("says the cycle runs, then how it ended, and reads the proposal again", async () => {
    api.press.mockImplementation(() => { tasks = [task({ confirmedCycle: "running" })]; return Promise.resolve({ task: task({}) }); });
    mount();
    fireEvent.click(await assign());
    await screen.findByText(/^Running one confirmed cycle: Mining X1-A-B1/);
    expect(screen.queryByRole("button", { name: /^Assign/ })).toBeNull();
    expect(api.events).not.toHaveBeenCalled();
    api.events.mockResolvedValue([
      { id: 1, type: "cycle_ended", detail: { shipSymbol: "S-1", cycle: "c-1", outcome: "completed" }, createdAt: "" } as never,
    ]);
    tasks = [task({ confirmedCycle: "none", cycleId: null, asteroidWaypoint: null })];
    await poll();
    await screen.findByText("The confirmed cycle completed.");
    await assign();
    expect(api.read).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["mining", "The confirmed cycle failed. Nothing goes on by itself; you can assign again."],
    ["contract", "The confirmed cycle failed, possibly with nothing bought. Nothing goes on by itself. Assigning again is a new cycle, which can buy again: check the ship's cargo and the credits first."],
  ] as const)("a failed %s cycle says whether to press again", async (taskKind, words) => {
    tasks = [task({ taskKind, confirmedCycle: "running" })];
    api.events.mockResolvedValue([{ id: 1, type: "cycle_ended", detail: { shipSymbol: "S-1", cycle: "c-1", outcome: "failed" }, createdAt: "" } as never]);
    mount();
    await screen.findByText(/^Running one confirmed cycle/);
    expect(api.read).not.toHaveBeenCalled();
    tasks = [];
    await poll();
    await screen.findByText(words);
  });

  it("an interrupted task says it is kept, and Assign continues it", async () => {
    tasks = [task({ confirmedCycle: "interrupted" })];
    mount();
    await screen.findByText("Interrupted: the task is kept. In Shadow nothing is sent for it until it is assigned again; arming Live resumes it. Assigning other work ends it.");
    await assign();
  });
});

describe("ShipAssign: an answer read while nothing was offered is not current (meta#485)", () => {
  const pollStatus = () => act(() => client.refetchQueries({ queryKey: queryKeys.autopilotStatus() }));
  const nothing = { proposal: null, stamp: "6" };
  const readWhileNotOffering = async (answer: Partial<ShipEvaluation>) => {
    api.read.mockResolvedValueOnce([evaluation(answer)]);
    mount();
    await pause(400);
    fireEvent.click(why());
    await vi.waitFor(() => { expect(api.read).toHaveBeenCalledTimes(1); });
    await pause();
  };
  const offeredAfresh = async () => {
    fireEvent.click(await assign());
    await vi.waitFor(() => { expect(api.press).toHaveBeenCalledWith("S-1", { kind: "mining", target: "X1-A-B1", proposal: true, stamp: "7" }, "t"); });
    expect(api.read).toHaveBeenCalledTimes(2);
  };

  it("a running cycle that ends", async () => {
    tasks = [task({ confirmedCycle: "running" })];
    await readWhileNotOffering(nothing);
    tasks = [];
    await poll();
    await offeredAfresh();
  });

  it.each([
    ["Live", { status: "armed", mode: "live" }],
    ["paused", { status: "paused", mode: "shadow" }],
  ] as const)("%s, then armed Shadow", async (_name, state) => {
    snapshot = state;
    await readWhileNotOffering(nothing);
    snapshot = SHADOW;
    await pollStatus();
    await offeredAfresh();
  });

  it("a manual ship handed back", async () => {
    tasks = [task({ manual: true })];
    await readWhileNotOffering({ status: "manual", proposal: null, options: [], offOptions: [] });
    tasks = [];
    await poll();
    await offeredAfresh();
    expect(screen.queryByText("In manual control, not evaluated")).toBeNull();
  });

  it("armed Shadow, away and back: read anew, once", async () => {
    mount();
    await assign();
    snapshot = { status: "armed", mode: "live" };
    await pollStatus();
    await vi.waitFor(() => { expect(screen.queryByRole("button", { name: "Assign" })).toBeNull(); });
    snapshot = SHADOW;
    await pollStatus();
    await assign();
    await pause(400);
    expect(api.read).toHaveBeenCalledTimes(2);
  });
});

describe("ShipAssign: fix round 2", () => {
  it("a tasks read that never answers: one evaluation read over several polls", { timeout: 20_000 }, async () => {
    vi.spyOn(automationService, "getShipTasks").mockRejectedValue(new Error("down"));
    mount();
    await vi.waitFor(() => { expect(api.read).toHaveBeenCalled(); }, { timeout: 5000 });
    for (let polls = 0; polls < 2; polls++) {
      act(() => { void client.refetchQueries({ queryKey: queryKeys.shipTasks() }); });
      // Short waits: one long act would batch the pending render away.
      for (let i = 0; i < 30; i++) await pause(50);
    }
    expect(api.read).toHaveBeenCalledTimes(1);
  });

  const failedEvent = [{ id: 1, type: "cycle_ended", detail: { shipSymbol: "S-1", cycle: "c-1", outcome: "failed" }, createdAt: "" } as never];
  const warning = /check the ship's cargo and the credits first/;
  const endContractCycle = async () => {
    tasks = [task({ taskKind: "contract", confirmedCycle: "running" })];
    const view = mount();
    await screen.findByText(/^Running one confirmed cycle/);
    tasks = [];
    await poll();
    await screen.findByText(warning);
    return view;
  };

  it("an unreadable event log still warns about the cargo", async () => {
    api.events.mockRejectedValue(new Error("down"));
    await endContractCycle();
  });

  it("a failed tasks poll does not take the warning away", { timeout: 15_000 }, async () => {
    api.events.mockResolvedValue(failedEvent);
    await endContractCycle();
    const read = vi.mocked(automationService.getShipTasks);
    read.mockRejectedValue(new Error("down"));
    await poll();
    read.mockImplementation(() => Promise.resolve(tasks));
    await poll();
    await screen.findByText(warning);
  });

  it("the warning goes with the next press", async () => {
    api.events.mockResolvedValue(failedEvent);
    api.press.mockRejectedValue(new ApiError(503, "the database is busy"));
    await endContractCycle();
    fireEvent.click(await assign());
    await screen.findByText("the database is busy");
    expect(screen.queryByText(warning)).toBeNull();
  });

  it("the warning goes with the next opening, not before it was shown", async () => {
    api.events.mockResolvedValue(failedEvent);
    const view = await endContractCycle();
    view.show("S-2");
    view.show("S-1");
    await assign();
    expect(screen.queryByText(warning)).toBeNull();
  });

  it("the ship screen reads again after a failed read", async () => {
    api.read.mockRejectedValueOnce(new ApiError(502, "a store did not answer"));
    mount(operator, false);
    fireEvent.click(await screen.findByRole("button", { name: "Read the proposal again" }));
    await assign();
    expect(api.read).toHaveBeenCalledTimes(2);
  });
});

describe("ShipAssign: a contract for a ship with cargo (meta#452)", () => {
  const NOTE = "Cargo aboard that the contract does not ask for is sold first.";
  const contract = () => evaluation({ proposal: { kind: "contract", target: "C1" } });
  const carrying = (carries: boolean) => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <OperatorContext.Provider value={operator}>
          <ShipAssign symbol="S-1" carries={carries} list />
        </OperatorContext.Provider>
      </QueryClientProvider>,
    );
  };

  it("says so beside a proposed contract", async () => {
    api.read.mockResolvedValue([contract()]);
    carrying(true);
    await assign();
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it("says so beside a contract in the other options, once the list is open", async () => {
    carrying(true);
    await assign();
    expect(screen.queryByText(NOTE)).toBeNull();
    fireEvent.click(why());
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it("says nothing for an empty hold", async () => {
    api.read.mockResolvedValue([contract()]);
    carrying(false);
    await assign();
    fireEvent.click(why());
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
