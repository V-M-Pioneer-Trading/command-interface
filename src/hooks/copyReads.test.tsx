import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentService } from "../api/agentService";
import { ApiError } from "../api/client";
import { OperatorContext, type Operator } from "../context/OperatorContext";
import { useAgentQuery, useContractsQuery, useShipsQuery } from "./queries";

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: () => false,
};
// The app default (src/main.tsx) is one retry; a per-query `retry` overrides it, so the copy reads must hold their rule themselves.
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 1 } } })}>
    <OperatorContext.Provider value={operator}>{children}</OperatorContext.Provider>
  </QueryClientProvider>
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// No copy yet answers 503 with Retry-After: the next poll asks again, the query does not hammer in between.
const CASES: [string, () => { isError: boolean }, "getAgent" | "getShips" | "getContracts"][] = [
  ["useAgentQuery", () => useAgentQuery(), "getAgent"],
  ["useShipsQuery", () => useShipsQuery(), "getShips"],
  ["useContractsQuery", () => useContractsQuery(), "getContracts"],
];
describe.each(CASES)("%s", (_, useIt, method) => {
  it("asks once on a 503 (no copy yet), with no retry", async () => {
    const read = vi.spyOn(agentService, method).mockRejectedValue(new ApiError(503, "no copy yet"));
    const { result } = renderHook(useIt, { wrapper });
    await waitFor(() => { expect(result.current.isError).toBe(true); });
    await new Promise((r) => setTimeout(r, 30));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("still retries once on another failure", async () => {
    const read = vi.spyOn(agentService, method).mockRejectedValue(new ApiError(502, "bad gateway"));
    const { result } = renderHook(useIt, { wrapper });
    await waitFor(() => { expect(result.current.isError).toBe(true); });
    expect(read).toHaveBeenCalledTimes(2);
  });
});
