import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "./context/AlertContext";
import { OperatorContext, type Operator } from "./context/OperatorContext";
import { contractEarnings, shipEarnings } from "./testing/earnings";
import { agentService, type Contract, type Ship } from "./api/agentService";
import { automationService, type ShipTask } from "./api/automationService";
import { WRITE_TIMEOUT_MS } from "./api/serviceClient";
import { queryKeys } from "./hooks/queryKeys";
import { useShipActions } from "./hooks/useShipActions";
import { FleetSection } from "./components/fleet/FleetSection";
import { ContractsSection } from "./components/contracts/ContractsSection";

// meta#345 item 3: a write whose fetch never answers. Reads are served by spies; only the writes go through the real
// service client and this fake fetch, which hangs on every POST and records it.
const TIMEOUT_TEXT = "no answer; the action may still have gone through";

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: () => true,
};

let posts: string[];
const pushAlert = vi.fn(() => 1);
let client: QueryClient;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  posts = [];
  vi.stubGlobal("fetch", (req: Request) => {
    if (req.method === "GET") return Promise.resolve(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
    posts.push(new URL(req.url).pathname);
    return new Promise<Response>(() => undefined);
  });
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  vi.spyOn(agentService, "getContractEarnings").mockResolvedValue(contractEarnings());
  vi.spyOn(automationService, "getStatus").mockResolvedValue({ mode: "shadow", status: "armed" });
  vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  pushAlert.mockClear();
});

const providers = (children: ReactNode) => (
  <QueryClientProvider client={client}>
    <AlertContext.Provider value={{ alerts: [], pushAlert, dismiss: vi.fn() }}>
      <OperatorContext.Provider value={operator}>{children}</OperatorContext.Provider>
    </AlertContext.Provider>
  </QueryClientProvider>
);
const newClient = () => (client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }));
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("write timeout (meta#345 item 3)", () => {
  it("a hung hand action: the ship is released after WRITE_TIMEOUT_MS, the alert is exact, the ship reads are refreshed, one call was sent", async () => {
    const invalidate = vi.spyOn(newClient(), "invalidateQueries");
    const { result } = renderHook(() => useShipActions("S-1"), { wrapper: ({ children }) => providers(children) });
    await waitFor(() => { expect(result.current.blocked).toBeNull(); });
    act(() => { result.current.act({ kind: "dock" }); });
    await waitFor(() => { expect(result.current.pending).toBe("dock"); });
    await wait(WRITE_TIMEOUT_MS - 1_000);
    expect(result.current.pending).toBe("dock");
    expect(pushAlert).not.toHaveBeenCalled();
    await wait(2_000);
    await waitFor(() => { expect(result.current.pending).toBeNull(); });
    expect(pushAlert).toHaveBeenCalledWith(TIMEOUT_TEXT);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.ships() });
    expect(posts).toEqual(["/api/fleet/v1/ships/S-1/dock"]);
    await wait(WRITE_TIMEOUT_MS * 2);
    expect(posts).toHaveLength(1);
  });

  it("a hung negotiate also refreshes the contracts and shows no success alert", async () => {
    const invalidate = vi.spyOn(newClient(), "invalidateQueries");
    const { result } = renderHook(() => useShipActions("S-1"), { wrapper: ({ children }) => providers(children) });
    await waitFor(() => { expect(result.current.blocked).toBeNull(); });
    act(() => { result.current.act({ kind: "negotiate" }); });
    await wait(WRITE_TIMEOUT_MS + 1_000);
    await waitFor(() => { expect(result.current.pending).toBeNull(); });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.contracts() });
    expect(pushAlert.mock.calls).toEqual([[TIMEOUT_TEXT]]);
  });

  it("a hung contract Fulfill: after the timeout the contracts and the agent are refreshed, no success alert, one call sent", async () => {
    const done: Contract = {
      id: "RUN00001",
      factionSymbol: "COSMIC",
      type: "PROCUREMENT",
      accepted: true,
      fulfilled: false,
      expiration: "2099-01-02T00:00:00Z",
      deadlineToAccept: "2099-01-01T00:00:00Z",
      terms: {
        deadline: "2099-01-03T00:00:00Z",
        payment: { onAccepted: 100, onFulfilled: 900 },
        deliver: [{ tradeSymbol: "IRON_ORE", destinationSymbol: "X1-A-B2", unitsRequired: 10, unitsFulfilled: 10 }],
      },
    };
    vi.spyOn(agentService, "getContracts").mockResolvedValue([done]);
    vi.spyOn(automationService, "getContractDecisions").mockResolvedValue({ contracts: [] });
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([]);
    const invalidate = vi.spyOn(newClient(), "invalidateQueries");
    render(providers(<ContractsSection />));
    fireEvent.click(await screen.findByRole("button", { name: "Fulfill" }));
    await waitFor(() => { expect(posts).toHaveLength(1); });
    invalidate.mockClear();
    await wait(WRITE_TIMEOUT_MS + 1_000);
    await waitFor(() => { expect(pushAlert).toHaveBeenCalledWith(TIMEOUT_TEXT); });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.contracts() });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.agent() });
    expect(pushAlert).toHaveBeenCalledTimes(1);
    await wait(WRITE_TIMEOUT_MS * 2);
    expect(posts).toHaveLength(1);
  });

  it("a Fleet batch: the hung ship times out, the remaining ships proceed, nothing is sent twice, the tasks are refreshed", async () => {
    const ship = (symbol: string) =>
      ({ symbol, frame: { symbol: "FRAME_PROBE" }, nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-A1", status: "DOCKED", route: { destination: { symbol: "X1-A-Z9" } } }, fuel: { current: 1, capacity: 2 }, cargo: { units: 0, capacity: 1 } }) as Ship;
    vi.spyOn(agentService, "getShips").mockResolvedValue([ship("S-1"), ship("S-2")]);
    const row = (shipSymbol: string) => ({ shipSymbol, taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-B1", contractId: null, manual: false }) as unknown as ShipTask;
    vi.spyOn(automationService, "getShipTasks").mockResolvedValue([row("S-1"), row("S-2")]);
    // S-1 hangs, S-2 answers at once.
    vi.stubGlobal("fetch", (req: Request) => {
      if (req.method === "GET") return Promise.resolve(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
      const path = new URL(req.url).pathname;
      posts.push(path);
      return path.includes("/S-1/") ? new Promise<Response>(() => undefined) : Promise.resolve(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
    });
    const invalidate = vi.spyOn(newClient(), "invalidateQueries");
    render(providers(<FleetSection />));
    await screen.findByRole("table");
    await waitFor(() => { expect(screen.getByText("Mining 2")).toBeTruthy(); });
    fireEvent.click(screen.getByRole("checkbox", { name: "Select S-1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select S-2" }));
    fireEvent.click(screen.getByRole("button", { name: /^Take manual control/ }));
    await waitFor(() => { expect(posts).toEqual(["/api/automation/v1/autopilot/ships/S-1/manual"]); });
    await wait(WRITE_TIMEOUT_MS + 1_000);
    await waitFor(() => { expect(posts).toHaveLength(2); });
    expect(posts[1]).toBe("/api/automation/v1/autopilot/ships/S-2/manual");
    await screen.findByText("1 done, 1 failed");
    expect(pushAlert).toHaveBeenCalledWith(expect.stringContaining(`S-1 (${TIMEOUT_TEXT})`), { sticky: true });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.shipTasks() });
    await wait(WRITE_TIMEOUT_MS * 2);
    expect(posts).toHaveLength(2);
  });
});
