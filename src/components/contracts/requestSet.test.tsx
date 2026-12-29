import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Contract } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { contractEarnings } from "../../testing/earnings";
import { ContractsSection } from "./ContractsSection";

/**
 * Criterion 6 of meta#403: opening the Contracts section costs at most one read more than before the redesign, the
 * shared all-ships task read, and only where a contract runs (Now with a running contract). The set is written out here
 * (service call and arguments, each once). Nothing is sent by an open that is a write.
 */

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
};

const contract = (id: string, accepted: boolean): Contract => ({
  id,
  factionSymbol: "COSMIC",
  type: "PROCUREMENT",
  accepted,
  fulfilled: false,
  expiration: "2099-01-02T00:00:00Z",
  deadlineToAccept: "2099-01-01T00:00:00Z",
  terms: {
    deadline: "2099-01-03T00:00:00Z",
    payment: { onAccepted: 100, onFulfilled: 900 },
    deliver: [{ tradeSymbol: "IRON_ORE", destinationSymbol: "X1-A-B2", unitsRequired: 10, unitsFulfilled: 4 }],
  },
});

const SERVICES = { agentService, automationService };

let calls: string[];
beforeEach(() => {
  calls = [];
  for (const [serviceName, service] of Object.entries(SERVICES)) {
    for (const key of Object.keys(service) as (keyof typeof service)[]) {
      const original = service[key] as unknown;
      if (typeof original !== "function") continue;
      vi.spyOn(service as Record<string, (...a: unknown[]) => unknown>, key).mockImplementation((...args: unknown[]) => {
        calls.push(`${serviceName}.${String(key)}(${JSON.stringify(args)})`);
        return Promise.resolve([]);
      });
    }
  }
  vi.spyOn(agentService, "getContractEarnings").mockImplementation(() => { calls.push("agentService.getContractEarnings([])"); return Promise.resolve(contractEarnings()); });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openRequests(contracts: Contract[], viewHistory: boolean): Promise<string[]> {
  vi.spyOn(agentService, "getContracts").mockImplementation(() => { calls.push("agentService.getContracts([])"); return Promise.resolve(contracts); });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
          <ContractsSection />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Contracts" });
  if (viewHistory) fireEvent.click(screen.getByRole("button", { name: "History" }));
  // Let every read settle, and a second beat for anything a late answer would start.
  for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 20)));
  return [...new Set(calls)].sort();
}

describe("the Contracts section's request set on open (meta#403, criterion 6)", () => {
  it("Now with a running contract and an offer", async () => {
    const set = await openRequests([contract("RUN00001", true), contract("OFF00001", false)], false);
    expect(set.filter((c) => !/\.(?:get|is)\w*\(/.test(c))).toEqual([]);
    expect(set).toMatchSnapshot();
  });

  it("Now with offers only", async () => {
    const set = await openRequests([contract("OFF00001", false)], false);
    expect(set.filter((c) => !/\.(?:get|is)\w*\(/.test(c))).toEqual([]);
    expect(set).toMatchSnapshot();
  });

  it("History", async () => {
    const set = await openRequests([contract("RUN00001", true), contract("OFF00001", false)], true);
    expect(set.filter((c) => !/\.(?:get|is)\w*\(/.test(c))).toEqual([]);
    expect(set).toMatchSnapshot();
  });
});
