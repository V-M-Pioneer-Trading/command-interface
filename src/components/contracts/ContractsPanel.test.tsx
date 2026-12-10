import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import { OperatorContext, SCOPE_FLEET_CONTROL, type Operator } from "../../context/OperatorContext";
import { agentService, type Contract } from "../../api/agentService";
import { queryKeys } from "../../hooks/queryKeys";
import { AlertBanner } from "../layout/AlertBanner";
import { ContractsPanel } from "./ContractsPanel";

// Pins what today's panel does on Accept and Fulfill, before the code moves into the Contracts section. No request
// reaches a service: both calls are spied.
const operator = (scopes: string[]): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: (s) => scopes.includes(s),
});

const contract = (id: string, over: Partial<Contract> = {}, delivered = 10, required = 10): Contract => ({
  id,
  factionSymbol: "COSMIC",
  type: "PROCUREMENT",
  accepted: false,
  fulfilled: false,
  expiration: "2099-01-02T00:00:00Z",
  deadlineToAccept: "2099-01-01T00:00:00Z",
  terms: {
    deadline: "2099-01-03T00:00:00Z",
    payment: { onAccepted: 100, onFulfilled: 900 },
    deliver: [{ tradeSymbol: "IRON_ORE", destinationSymbol: "X1-A-B2", unitsRequired: required, unitsFulfilled: delivered }],
  },
  ...over,
});

function mount(contracts: Contract[], op: Operator = operator([SCOPE_FLEET_CONTROL])) {
  vi.spyOn(agentService, "getContracts").mockResolvedValue(contracts);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <AlertBanner />
        <OperatorContext.Provider value={op}>
          <ContractsPanel onClose={() => undefined} />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
  return { invalidate };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ContractsPanel accept and fulfill", () => {
  it("Accept sends the contract id and the token, then refreshes contracts and agent", async () => {
    const accept = vi.spyOn(agentService, "acceptContract").mockResolvedValue({} as never);
    const { invalidate } = mount([contract("offer-0001")]);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => { expect(accept).toHaveBeenCalledWith("offer-0001", "tok"); });
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.contracts() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.agent() });
    });
  });

  it("Fulfill sends the contract id and the token, then refreshes contracts and agent", async () => {
    const fulfill = vi.spyOn(agentService, "fulfillContract").mockResolvedValue({} as never);
    const { invalidate } = mount([contract("run-00001", { accepted: true })]);
    fireEvent.click(await screen.findByRole("button", { name: "Fulfill" }));
    await waitFor(() => { expect(fulfill).toHaveBeenCalledWith("run-00001", "tok"); });
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.contracts() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.agent() });
    });
  });

  it("a rejected Accept raises an alert with the error, a rejected Fulfill falls back to its own text", async () => {
    vi.spyOn(agentService, "acceptContract").mockRejectedValue(new Error("Contract expired"));
    vi.spyOn(agentService, "fulfillContract").mockRejectedValue(new Error(""));
    mount([contract("offer-0001"), contract("run-00001", { accepted: true })]);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Contract expired")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fulfill" }));
    expect(await screen.findByText("Failed to fulfill contract")).toBeTruthy();
  });

  it("Fulfill is disabled with its reason while one unit is short, and enabled once every term is delivered", async () => {
    mount([contract("run-short1", { accepted: true }, 9, 10)]);
    const fulfill = await screen.findByRole<HTMLButtonElement>("button", { name: "Fulfill" });
    expect(fulfill.disabled).toBe(true);
    expect(fulfill.title).toBe("Deliver all required cargo first");
    cleanup();
    mount([contract("run-full01", { accepted: true }, 10, 10)]);
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Fulfill" })).disabled).toBe(false);
  });

  it("a contract with no deliver terms counts as delivered", async () => {
    const c = contract("run-null01", { accepted: true });
    c.terms.deliver = null;
    mount([c]);
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Fulfill" })).disabled).toBe(false);
  });

  it("without fleet:control both buttons are rendered disabled", async () => {
    mount([contract("offer-0001"), contract("run-00001", { accepted: true })], operator([]));
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Accept" })).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Fulfill" }).disabled).toBe(true);
  });

  it("while one mutation is pending both buttons are disabled", async () => {
    vi.spyOn(agentService, "acceptContract").mockReturnValue(new Promise(() => undefined));
    mount([contract("offer-0001"), contract("run-00001", { accepted: true })]);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: "Accept" }).disabled).toBe(true); });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Fulfill" }).disabled).toBe(true);
  });
});
