import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OperatorContext, type Operator } from "../context/OperatorContext";
import { navigationService } from "../api/navigationService";
import { NotStoredError } from "../api/client";
import { useMarketQuery, useResetNavigationReadsOnSignInChange } from "./queries";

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

// A visitor's cached 401 must not stay for the operator who signs in without a reload (meta#199).
it("a visitor's cached miss is asked again, with the token, when the page turns signed in", async () => {
  const get = vi.spyOn(navigationService, "getMarket").mockImplementation((_symbol, token) =>
    token === undefined || token === null ? Promise.reject(new NotStoredError(401)) : Promise.resolve({ symbol: "X1-A-A1", tradeGoods: [] } as never),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let current = operator({});
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={current}>{children}</OperatorContext.Provider>
    </QueryClientProvider>
  );
  const view = renderHook(() => { const query = useMarketQuery("X1-A-A1"); useResetNavigationReadsOnSignInChange(); return query; }, { wrapper });
  await waitFor(() => { expect(view.result.current.isError).toBe(true); });
  current = operator({ isSignedIn: true, getToken: () => Promise.resolve("t") });
  view.rerender();
  await waitFor(() => { expect(view.result.current.isSuccess).toBe(true); });
  expect(get).toHaveBeenLastCalledWith("X1-A-A1", "t");
});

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
