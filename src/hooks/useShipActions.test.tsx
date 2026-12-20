import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../context/AlertContext";
import { LOG_IN_REASON, NO_CONTROL_SCOPE_REASON, OperatorContext, type Operator } from "../context/OperatorContext";
import { agentService } from "../api/agentService";
import { automationService } from "../api/automationService";
import { fleetService, type ShipSurvey } from "../api/fleetService";
import { queryKeys } from "./queryKeys";
import { useShipActions } from "./useShipActions";

const operator = (over: Partial<Operator> = {}): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
  ...over,
});

const survey = (signature: string) => ({ signature, symbol: "X1-A-B2", size: "SMALL", deposits: [], expiration: "2099-01-01T00:00:00.000Z" }) as ShipSurvey;

let client: QueryClient;
const pushAlert = vi.fn();
const setup = (symbol: string | null, op: Operator = operator()) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={op}>
        <AlertContext.Provider value={{ alerts: [], pushAlert, dismiss: () => undefined }}>{children}</AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>
  );
  return renderHook(({ symbol: s }) => useShipActions(s), { wrapper, initialProps: { symbol } });
};

afterEach(() => { pushAlert.mockReset(); });

describe("useShipActions: one call per kind", () => {
  it.each([
    ["orbit", () => vi.spyOn(fleetService, "orbit"), { kind: "orbit" }, ["S-1", "tok"]],
    ["dock", () => vi.spyOn(fleetService, "dock"), { kind: "dock" }, ["S-1", "tok"]],
    ["navigate", () => vi.spyOn(fleetService, "navigate"), { kind: "navigate", waypointSymbol: "W" }, ["S-1", "W", "tok"]],
    ["refuel", () => vi.spyOn(fleetService, "refuel"), { kind: "refuel" }, ["S-1", "tok"]],
    ["extract", () => vi.spyOn(fleetService, "extract"), { kind: "extract" }, ["S-1", "tok"]],
    ["survey", () => vi.spyOn(fleetService, "survey"), { kind: "survey" }, ["S-1", "tok"]],
    ["flightMode", () => vi.spyOn(fleetService, "setFlightMode"), { kind: "flightMode", flightMode: "BURN" }, ["S-1", "BURN", "tok"]],
    ["sell", () => vi.spyOn(agentService, "sell"), { kind: "sell", tradeSymbol: "G", units: 2 }, ["S-1", "G", 2, "tok"]],
    ["buy", () => vi.spyOn(agentService, "purchaseCargo"), { kind: "buy", tradeSymbol: "G", units: 3 }, ["S-1", "G", 3, "tok"]],
    ["deliver", () => vi.spyOn(fleetService, "deliverContract"), { kind: "deliver", contractId: "C", tradeSymbol: "G", units: 1 }, ["C", "S-1", "G", 1, "tok"]],
    ["transfer", () => vi.spyOn(fleetService, "transferCargo"), { kind: "transfer", targetShipSymbol: "S-2", tradeSymbol: "G", units: 1 }, ["S-1", "G", 1, "S-2", "tok"]],
    ["jettison", () => vi.spyOn(fleetService, "jettison"), { kind: "jettison", tradeSymbol: "G", units: 4 }, ["S-1", "G", 4, "tok"]],
    ["negotiate", () => vi.spyOn(fleetService, "negotiateContract"), { kind: "negotiate" }, ["S-1", "tok"]],
  ] as const)("%s", async (_name, spy, action, args) => {
    const service = spy().mockResolvedValue({} as never);
    const { result } = setup("S-1");
    act(() => { result.current.act(action); });
    await waitFor(() => { expect(service).toHaveBeenCalledWith(...(args as unknown as [never])); });
  });

  it.each([
    ["installMount", "Installed"],
    ["removeMount", "Removed"],
    ["installModule", "Installed"],
    ["removeModule", "Removed"],
  ] as const)("%s: one call, then exactly ships and agent invalidated (cargo and cooldown ride the ships copy); the alert names the part and the fee", async (kind, verb) => {
    const service = vi.spyOn(fleetService, kind).mockResolvedValue({ data: { transaction: { totalPrice: 3000 } } } as never);
    const { result } = setup("S-1");
    const spy = vi.spyOn(client, "invalidateQueries");
    const done = vi.fn();
    act(() => { result.current.act({ kind, symbol: "MOUNT_X", name: "Mining Laser I" }, done); });
    await waitFor(() => { expect(done).toHaveBeenCalledTimes(1); });
    expect(service).toHaveBeenCalledTimes(1);
    expect(service).toHaveBeenCalledWith("S-1", "MOUNT_X", "tok");
    expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.ships(), queryKeys.agent()]);
    expect(pushAlert).toHaveBeenCalledWith(`${verb} Mining Laser I · fee ${(3000).toLocaleString()} credits`, expect.anything());
  });

  it("an outfitting failure shows the game's message and runs no onDone (it re-reads: see the 504 test)", async () => {
    vi.spyOn(fleetService, "installMount").mockRejectedValue(new Error("Ship is not docked"));
    const { result } = setup("S-1");
    const done = vi.fn();
    act(() => { result.current.act({ kind: "installMount", symbol: "MOUNT_X" }, done); });
    await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith("Ship is not docked"); });
    expect(done).not.toHaveBeenCalled();
  });

  it.each(["installMount", "removeMount", "installModule", "removeModule"] as const)(
    "%s failing (the call may have gone through) re-reads ships and agent, and never retries",
    async (kind) => {
      const service = vi.spyOn(fleetService, kind).mockRejectedValue(new Error("504"));
      const { result } = setup("S-1");
      const spy = vi.spyOn(client, "invalidateQueries");
      act(() => { result.current.act({ kind, symbol: "X" }); });
      await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith("504"); });
      expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.ships(), queryKeys.agent()]);
      expect(service).toHaveBeenCalledTimes(1);
    },
  );

  it("extract with a survey sends that survey", async () => {
    const s = survey("sig");
    const extractWithSurvey = vi.spyOn(fleetService, "extractWithSurvey").mockResolvedValue({});
    const { result } = setup("S-1");
    act(() => { result.current.act({ kind: "extractWithSurvey", survey: s }); });
    await waitFor(() => { expect(extractWithSurvey).toHaveBeenCalledWith("S-1", s, "tok"); });
  });
});

describe("useShipActions: invalidation and alerts", () => {
  it("a ship action invalidates the ships copy, which carries its cargo and cooldown", async () => {
    vi.spyOn(fleetService, "orbit").mockResolvedValue({});
    const { result } = setup("S-1");
    const spy = vi.spyOn(client, "invalidateQueries");
    act(() => { result.current.act({ kind: "orbit" }); });
    await waitFor(() => { expect(spy).toHaveBeenCalledTimes(1); });
    expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.ships()]);
  });

  it("refuel, sell and buy also invalidate the agent; deliver also the contracts", async () => {
    vi.spyOn(agentService, "sell").mockResolvedValue({} as never);
    vi.spyOn(fleetService, "deliverContract").mockResolvedValue({});
    const { result } = setup("S-1");
    const spy = vi.spyOn(client, "invalidateQueries");
    act(() => { result.current.act({ kind: "sell", tradeSymbol: "G", units: 1 }); });
    await waitFor(() => { expect(spy.mock.calls.some(([f]) => f?.queryKey?.[0] === "agent")).toBe(true); });
    await waitFor(() => { expect(result.current.pending).toBeNull(); });
    spy.mockClear();
    act(() => { result.current.act({ kind: "deliver", contractId: "C", tradeSymbol: "G", units: 1 }); });
    await waitFor(() => { expect(spy.mock.calls.some(([f]) => f?.queryKey?.[0] === "contracts")).toBe(true); });
  });

  it("refuel reports the units, or that nothing was refuelled, as info", async () => {
    const refuel = vi.spyOn(fleetService, "refuel").mockResolvedValue({ data: { transaction: { units: 7 } } });
    const { result } = setup("S-1");
    act(() => { result.current.act({ kind: "refuel" }); });
    await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith("Refueled 7 units", { severity: "info", timeoutMs: 3000 }); });
    await waitFor(() => { expect(result.current.pending).toBeNull(); });
    refuel.mockResolvedValue({ data: { transaction: { units: 0 } } });
    act(() => { result.current.act({ kind: "refuel" }); });
    await waitFor(() => {
      expect(pushAlert).toHaveBeenCalledWith("Tank already full (or ship has no fuel tank) — nothing to refuel", { severity: "info" });
    });
  });

  it("a failure pushes the service's message, or the action's own fallback", async () => {
    vi.spyOn(fleetService, "orbit").mockRejectedValue(new Error("no orbit for you"));
    vi.spyOn(fleetService, "survey").mockRejectedValue(new Error(""));
    const { result } = setup("S-1");
    act(() => { result.current.act({ kind: "orbit" }); });
    await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith("no orbit for you"); });
    await waitFor(() => { expect(result.current.pending).toBeNull(); });
    act(() => { result.current.act({ kind: "survey" }); });
    await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith("Survey failed"); });
  });
});

describe("useShipActions: busy survives a remount (fix 1b)", () => {
  it("an action still running when the hook unmounts keeps the same ship blocked, with its kind pending, in a new instance", async () => {
    vi.spyOn(fleetService, "installMount").mockImplementation(() => new Promise(() => undefined));
    const first = setup("S-1");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <OperatorContext.Provider value={operator()}>
          <AlertContext.Provider value={{ alerts: [], pushAlert, dismiss: () => undefined }}>{children}</AlertContext.Provider>
        </OperatorContext.Provider>
      </QueryClientProvider>
    );
    act(() => { first.result.current.act({ kind: "installMount", symbol: "MOUNT_X" }); });
    await waitFor(() => { expect(first.result.current.pending).toBe("installMount"); });
    first.unmount();
    const second = renderHook(() => useShipActions("S-1"), { wrapper });
    await waitFor(() => { expect(second.result.current.blocked).toBe("Another action is running"); });
    expect(second.result.current.pending).toBe("installMount");
    act(() => { second.result.current.act({ kind: "removeMount", symbol: "MOUNT_X" }); });
    expect(fleetService.installMount).toHaveBeenCalledTimes(1);
    expect(vi.spyOn(fleetService, "removeMount")).not.toHaveBeenCalled();
    const other = renderHook(() => useShipActions("S-2"), { wrapper });
    expect(other.result.current.blocked).toBeNull();
  });
});

describe("useShipActions: gating", () => {
  it("no symbol, signed out, no fleet:control: blocked with a reason, and act calls nothing", () => {
    const orbit = vi.spyOn(fleetService, "orbit").mockResolvedValue({});
    const none = setup(null);
    expect(none.result.current.blocked).toBe("No ship selected");
    const out = setup("S-1", operator({ isSignedIn: false, can: () => false }));
    expect(out.result.current.blocked).toBe(LOG_IN_REASON);
    const noScope = setup("S-1", operator({ can: () => false }));
    expect(noScope.result.current.blocked).toBe(NO_CONTROL_SCOPE_REASON);
    for (const r of [none, out, noScope]) act(() => { r.result.current.act({ kind: "orbit" }); });
    expect(orbit).not.toHaveBeenCalled();
  });

  it("while an action runs the others are blocked and a second act calls nothing", async () => {
    const orbit = vi.spyOn(fleetService, "orbit").mockReturnValue(new Promise(() => undefined));
    const dock = vi.spyOn(fleetService, "dock").mockResolvedValue({});
    const { result } = setup("S-1");
    expect(result.current.blocked).toBeNull();
    act(() => { result.current.act({ kind: "orbit" }); });
    await waitFor(() => { expect(result.current.pending).toBe("orbit"); });
    expect(result.current.blocked).toBe("Another action is running");
    act(() => { result.current.act({ kind: "dock" }); });
    expect(dock).not.toHaveBeenCalled();
    expect(orbit).toHaveBeenCalledTimes(1);
  });
});

describe("useShipActions: the symbol is pinned at the call", () => {
  it("a rerender with another ship mid-flight changes neither the call nor the survey tag", async () => {
    let resolve: (v: unknown) => void = () => undefined;
    const survey1 = vi.spyOn(fleetService, "survey").mockReturnValue(new Promise((r) => { resolve = r; }) as never);
    const { result, rerender } = setup("S-1");
    const invalidate = vi.spyOn(client, "invalidateQueries");
    act(() => { result.current.act({ kind: "survey" }); });
    await waitFor(() => { expect(survey1).toHaveBeenCalledWith("S-1", "tok"); });

    rerender({ symbol: "S-2" });
    expect(result.current.surveys).toEqual([]);
    await act(async () => { resolve({ data: { surveys: [survey("one")] } }); await Promise.resolve(); });

    await waitFor(() => { expect(invalidate.mock.calls.map(([f]) => f?.queryKey)).toContainEqual(queryKeys.ships()); });
    expect(client.getQueryData<ShipSurvey[]>(queryKeys.surveys("S-1"))?.map((s) => s.signature)).toEqual(["one"]);
    expect(client.getQueryData<ShipSurvey[]>(queryKeys.surveys("S-2"))).toEqual([]);
  });
});

describe("useShipActions: surveys", () => {
  it("accumulate per ship, survive a remount, and never show another ship's", async () => {
    vi.spyOn(fleetService, "survey")
      .mockResolvedValueOnce({ data: { surveys: [survey("a1")] } })
      .mockResolvedValueOnce({ data: { surveys: [survey("a2")] } });
    const first = setup("S-A");
    act(() => { first.result.current.act({ kind: "survey" }); });
    await waitFor(() => { expect(first.result.current.surveys.map((s) => s.signature)).toEqual(["a1"]); });
    await waitFor(() => { expect(first.result.current.pending).toBeNull(); });
    act(() => { first.result.current.act({ kind: "survey" }); });
    await waitFor(() => { expect(first.result.current.surveys.map((s) => s.signature)).toEqual(["a1", "a2"]); });

    first.rerender({ symbol: "S-B" });
    expect(first.result.current.surveys).toEqual([]);
    first.rerender({ symbol: "S-A" });
    expect(first.result.current.surveys).toHaveLength(2);
  });
});

describe("useShipActions: the autopilot lock (meta#191)", () => {
  const LOCK = "On autopilot. Take manual control first";
  const answer = (manual: boolean) => {
    vi.spyOn(automationService, "getStatus").mockResolvedValue({ status: "armed", mode: "live" });
    vi.spyOn(automationService, "getShipTasks").mockResolvedValue([{ shipSymbol: "S-1", manual }] as never);
  };

  it("blocks with the exact lock reason once both reads answered, and not for a manual ship", async () => {
    answer(false);
    const { result, unmount } = setup("S-1");
    await waitFor(() => { expect(result.current.blocked).toBe(LOCK); });
    unmount();
    answer(true);
    const manual = setup("S-1");
    await waitFor(() => { expect(vi.mocked(automationService.getShipTasks)).toHaveBeenCalled(); });
    await waitFor(() => { expect(manual.result.current.blocked).toBeNull(); });
  });

  it("act does nothing while locked", async () => {
    answer(false);
    const orbit = vi.spyOn(fleetService, "orbit").mockResolvedValue({});
    const { result } = setup("S-1");
    await waitFor(() => { expect(result.current.blocked).toBe(LOCK); });
    act(() => { result.current.act({ kind: "orbit" }); });
    expect(orbit).not.toHaveBeenCalled();
  });

  it("puts signed out and the missing scope before the lock", async () => {
    answer(false);
    const signedOut = setup("S-1", operator({ isSignedIn: false }));
    await waitFor(() => { expect(vi.mocked(automationService.getShipTasks)).toHaveBeenCalled(); });
    expect(signedOut.result.current.blocked).toBe(LOG_IN_REASON);
    const noScope = setup("S-1", operator({ can: () => false }));
    await waitFor(() => { expect(noScope.result.current.blocked).toBe(NO_CONTROL_SCOPE_REASON); });
  });

  it("puts the lock before busy", async () => {
    answer(false);
    vi.spyOn(fleetService, "orbit").mockReturnValue(new Promise(() => undefined));
    const { result } = setup("S-1");
    // Not locked yet: the reads have not answered, so the action starts.
    act(() => { result.current.act({ kind: "orbit" }); });
    await waitFor(() => { expect(result.current.pending).toBe("orbit"); });
    await waitFor(() => { expect(result.current.blocked).toBe(LOCK); });
  });
});

describe("useShipActions: the second batch of hand actions (meta#344)", () => {
  const ONE_CALL = [
    ["siphon", () => vi.spyOn(fleetService, "siphon"), { kind: "siphon" }, ["S-1", "tok"]],
    ["refine", () => vi.spyOn(fleetService, "refine"), { kind: "refine", produce: "COPPER" }, ["S-1", "COPPER", "tok"]],
    ["scanSystems", () => vi.spyOn(fleetService, "scanSystems"), { kind: "scanSystems" }, ["S-1", "tok"]],
    ["scanWaypoints", () => vi.spyOn(fleetService, "scanWaypoints"), { kind: "scanWaypoints" }, ["S-1", "tok"]],
    ["scanShips", () => vi.spyOn(fleetService, "scanShips"), { kind: "scanShips" }, ["S-1", "tok"]],
    ["chart", () => vi.spyOn(fleetService, "chart"), { kind: "chart" }, ["S-1", "tok"]],
    ["repair", () => vi.spyOn(fleetService, "repair"), { kind: "repair" }, ["S-1", "tok"]],
    ["scrap", () => vi.spyOn(fleetService, "scrap"), { kind: "scrap" }, ["S-1", "tok"]],
  ] as const;

  it.each(ONE_CALL)("%s: exactly one service call with the expected arguments, and nothing else is called", async (_n, spy, action, args) => {
    const service = spy().mockResolvedValue({});
    const price = vi.spyOn(fleetService, "repairPrice");
    const { result } = setup("S-1");
    act(() => { result.current.act(action); });
    await waitFor(() => { expect(result.current.pending).toBeNull(); expect(service).toHaveBeenCalledTimes(1); });
    expect(service).toHaveBeenCalledWith(...(args as unknown as [never]));
    expect(price).not.toHaveBeenCalled();
  });

  it.each(ONE_CALL)("%s: obeys the hand-control gate (signed out, no scope: no call)", (_n, spy, action) => {
    const service = spy().mockResolvedValue({});
    for (const op of [operator({ isSignedIn: false, can: () => false }), operator({ can: () => false })]) {
      const { result } = setup("S-1", op);
      act(() => { result.current.act(action); });
    }
    expect(service).not.toHaveBeenCalled();
  });

  it("siphon, refine and the ship scans re-read only the ships copy; the systems scan also the known-systems list", async () => {
    vi.spyOn(fleetService, "siphon").mockResolvedValue({});
    vi.spyOn(fleetService, "scanSystems").mockResolvedValue({ data: { systems: [{ symbol: "X1-A" }, { symbol: "X1-B" }] } });
    const { result } = setup("S-1");
    const spy = vi.spyOn(client, "invalidateQueries");
    act(() => { result.current.act({ kind: "siphon" }); });
    await waitFor(() => { expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.ships()]); });
    await waitFor(() => { expect(result.current.pending).toBeNull(); });
    spy.mockClear();
    act(() => { result.current.act({ kind: "scanSystems" }); });
    await waitFor(() => { expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.knownSystems(), queryKeys.ships()]); });
    expect(pushAlert).toHaveBeenCalledWith("S-1 scan found 2 systems: X1-A, X1-B", expect.anything());
  });

  it("chart and repair also re-read the agent copy; the chart alert names the reward", async () => {
    vi.spyOn(fleetService, "chart").mockResolvedValue({ data: { transaction: { totalPrice: 1500 }, chart: { waypointSymbol: "X1-A-B2" } } });
    vi.spyOn(fleetService, "repair").mockResolvedValue({ data: { transaction: { totalPrice: 40 } } });
    const { result } = setup("S-1");
    const spy = vi.spyOn(client, "invalidateQueries");
    act(() => { result.current.act({ kind: "chart" }); });
    await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith(`S-1 charted X1-A-B2 · reward ${(1500).toLocaleString()} credits`, expect.anything()); });
    expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.ships(), queryKeys.agent()]);
    await waitFor(() => { expect(result.current.pending).toBeNull(); });
    spy.mockClear();
    act(() => { result.current.act({ kind: "repair" }); });
    await waitFor(() => { expect(spy.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.ships(), queryKeys.agent()]); });
  });

  it("chart and a waypoint scan re-read the system's stored waypoints only when the known-systems list holds it charted", async () => {
    vi.spyOn(fleetService, "chart").mockResolvedValue({});
    vi.spyOn(fleetService, "scanWaypoints").mockResolvedValue({ data: { waypoints: [{ symbol: "W1" }] } });
    const { result } = setup("S-1");
    client.setQueryData(queryKeys.ships(), [{ symbol: "S-1", nav: { systemSymbol: "X1-A" } }]);
    const spy = vi.spyOn(client, "invalidateQueries");
    const roots = () => spy.mock.calls.map(([f]) => f?.queryKey?.[0]);
    client.setQueryData(queryKeys.knownSystems(), { data: [{ symbol: "X1-A", charted: false }], total: 1 });
    act(() => { result.current.act({ kind: "chart" }); });
    await waitFor(() => { expect(result.current.pending).toBeNull(); });
    expect(roots()).not.toContain("systemWaypoints");
    client.setQueryData(queryKeys.knownSystems(), { data: [{ symbol: "X1-A", charted: true }], total: 1 });
    act(() => { result.current.act({ kind: "scanWaypoints" }); });
    await waitFor(() => { expect(roots()).toContain("systemWaypoints"); });
    expect(spy.mock.calls.find(([f]) => f?.queryKey?.[0] === "systemWaypoints")?.[0]?.queryKey).toEqual(queryKeys.systemWaypoints("X1-A"));
  });

  it("scrap removes the ship from the ships cache and goes to Fleet, with no ships read; the agent copy is re-read", async () => {
    vi.spyOn(fleetService, "scrap").mockResolvedValue({ data: { transaction: { totalPrice: 900 } } });
    const { result } = setup("S-1");
    const read = vi.fn(() => new Promise<unknown[]>(() => undefined));
    client.setQueryData(queryKeys.ships(), [{ symbol: "S-1" }, { symbol: "S-2" }]);
    // A ships poll in flight: cancelled, never resurrecting the ship.
    void client.fetchQuery({ queryKey: queryKeys.ships(), queryFn: read, staleTime: 0 }).catch(() => undefined);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockClear();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    window.location.hash = "#/ship/S-1";
    act(() => { result.current.act({ kind: "scrap" }); });
    await waitFor(() => { expect(window.location.hash).toBe("#/fleet"); });
    expect(client.getQueryData(queryKeys.ships())).toEqual([{ symbol: "S-2" }]);
    expect(invalidate.mock.calls.map(([f]) => f?.queryKey)).toEqual([queryKeys.agent()]);
    expect(read).not.toHaveBeenCalled();
    expect(pushAlert).toHaveBeenCalledWith(`S-1 scrapped · paid ${(900).toLocaleString()} credits`, expect.anything());
  });

  it("a failed scrap keeps the ship, shows the game's message and does not leave", async () => {
    vi.spyOn(fleetService, "scrap").mockRejectedValue(new Error("Ship is not at a shipyard"));
    const { result } = setup("S-1");
    client.setQueryData(queryKeys.ships(), [{ symbol: "S-1" }]);
    window.location.hash = "#/ship/S-1";
    act(() => { result.current.act({ kind: "scrap" }); });
    await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith("Ship is not at a shipyard"); });
    expect(client.getQueryData(queryKeys.ships())).toEqual([{ symbol: "S-1" }]);
    expect(window.location.hash).toBe("#/ship/S-1");
  });
});
