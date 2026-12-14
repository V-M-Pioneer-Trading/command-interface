import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { OperatorContext, type Operator } from "../context/OperatorContext";
import { navigationService } from "../api/navigationService";
import { queryKeys } from "./queryKeys";
import { useKnownSystemsQuery, useShipSystemWaypointReads, useSystemWaypointsQuery } from "./queries";

// The request rules of the galaxy level (meta#298), on a client with the production default `retry: 1`: a first walk
// of a system calls the game, so a failed one is asked once per page load, whatever remounts, reconnects or collects.

const operator: Operator = {
  isLoaded: true,
  isSignedIn: false,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve(null),
  can: () => false,
};

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>
    <OperatorContext.Provider value={operator}>{children}</OperatorContext.Provider>
  </QueryClientProvider>
);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

const failedWalk = () => vi.spyOn(navigationService, "getSystemWaypoints").mockRejectedValue(new Error("502"));

describe("one waypoint read per ship system per page load", () => {
  it("asks the game once for a failed first walk, with the global retry on", async () => {
    const read = failedWalk();
    const { result } = renderHook(() => useShipSystemWaypointReads(["X1-B"]), { wrapper });
    await waitFor(() => { expect(result.current[0]?.isError).toBe(true); });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("does not ask again when the shown system's observer mounts on the same failed key", async () => {
    const read = failedWalk();
    const ships = renderHook(() => useShipSystemWaypointReads(["X1-B"]), { wrapper });
    await waitFor(() => { expect(ships.result.current[0]?.isError).toBe(true); });
    const shown = renderHook(() => useSystemWaypointsQuery("X1-B"), { wrapper });
    await act(async () => { await Promise.resolve(); });
    expect(shown.result.current.isError).toBe(true);
    ships.unmount();
    shown.unmount();
    renderHook(() => useSystemWaypointsQuery("X1-B"), { wrapper });
    await act(async () => { await Promise.resolve(); });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("does not ask again when the network drops and returns", async () => {
    const read = failedWalk();
    const { result } = renderHook(() => useSystemWaypointsQuery("X1-B"), { wrapper });
    await waitFor(() => { expect(result.current.isError).toBe(true); });
    act(() => { onlineManager.setOnline(false); });
    act(() => { onlineManager.setOnline(true); });
    await act(async () => { await Promise.resolve(); });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("keeps the answer past the default five minutes with no observer", async () => {
    const read = failedWalk();
    const first = renderHook(() => useSystemWaypointsQuery("X1-B"), { wrapper });
    await waitFor(() => { expect(first.result.current.isError).toBe(true); });
    first.unmount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(client.getQueryCache().find({ queryKey: queryKeys.systemWaypoints("X1-B") })).toBeDefined();
    vi.useRealTimers();
    renderHook(() => useSystemWaypointsQuery("X1-B"), { wrapper });
    await act(async () => { await Promise.resolve(); });
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("the known-systems list", () => {
  it("is read once inside its minute, again after it, and not on a focus", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const read = vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [], total: 0 });
    const first = renderHook(() => useKnownSystemsQuery(), { wrapper });
    await waitFor(() => { expect(first.result.current.isSuccess).toBe(true); });
    first.unmount();
    vi.setSystemTime(Date.now() + 30_000);
    const second = renderHook(() => useKnownSystemsQuery(), { wrapper });
    await act(async () => { await Promise.resolve(); });
    expect(read).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(read).toHaveBeenCalledTimes(1);
    second.unmount();
    vi.setSystemTime(Date.now() + 40_000);
    renderHook(() => useKnownSystemsQuery(), { wrapper });
    await waitFor(() => { expect(read).toHaveBeenCalledTimes(2); });
  });
});
