import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OperatorContext, type Operator } from "../context/OperatorContext";
import { navigationService } from "../api/navigationService";
import { useMarketQuery } from "./queries";

// A navigation miss is cached for good (retry false, gcTime Infinity), so a read sent before Clerk has loaded, with no
// token, would pin a visitor's 401 on an operator. The read waits for `isLoaded` and for nothing else (meta#199).
const operator = (over: Partial<Operator>): Operator => ({
  isLoaded: true,
  isSignedIn: false,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve(null),
  can: () => false,
  ...over,
});

function run(op: Operator) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={op}>{children}</OperatorContext.Provider>
    </QueryClientProvider>
  );
  return renderHook(() => useMarketQuery("X1-A-A1"), { wrapper });
}

afterEach(cleanup);

describe("navigation reads wait for Clerk (meta#199)", () => {
  it("send nothing while Clerk loads", async () => {
    const get = vi.spyOn(navigationService, "getMarket").mockResolvedValue({} as never);
    run(operator({ isLoaded: false }));
    await new Promise((r) => setTimeout(r, 50));
    expect(get).not.toHaveBeenCalled();
  });

  it("an operator's first read carries the token", async () => {
    const get = vi.spyOn(navigationService, "getMarket").mockResolvedValue({} as never);
    run(operator({ isSignedIn: true, getToken: () => Promise.resolve("t") }));
    await waitFor(() => { expect(get).toHaveBeenCalledWith("X1-A-A1", "t"); });
  });

  it("a visitor's read fires at once when Clerk has loaded, with no token", async () => {
    const get = vi.spyOn(navigationService, "getMarket").mockResolvedValue({} as never);
    run(operator({}));
    await waitFor(() => { expect(get).toHaveBeenCalledWith("X1-A-A1", null); });
  });
});
