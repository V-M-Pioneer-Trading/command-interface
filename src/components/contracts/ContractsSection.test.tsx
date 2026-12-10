import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import {
  NO_CONTROL_SCOPE_REASON,
  OperatorContext,
  SCOPE_FLEET_CONTROL,
  type Operator,
} from "../../context/OperatorContext";
import { agentService, type Contract } from "../../api/agentService";
import { automationService, type Knob } from "../../api/automationService";
import { queryKeys } from "../../hooks/queryKeys";
import { AlertBanner } from "../layout/AlertBanner";
import { ContractsSection } from "./ContractsSection";

// No request reaches a service: the reads and both mutations are spied.
const signedIn = (scopes: string[]): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: (s) => scopes.includes(s),
});
const signedOut: Operator = { ...signedIn([]), isSignedIn: false, getToken: () => Promise.resolve(null) };

const FAR = "2099-01-03T00:00:00Z";
const contract = (id: string, over: Partial<Contract> = {}, delivered = 10, required = 10): Contract => ({
  id,
  factionSymbol: "COSMIC",
  type: "PROCUREMENT",
  accepted: false,
  fulfilled: false,
  expiration: "2099-01-02T00:00:00Z",
  deadlineToAccept: "2099-01-01T00:00:00Z",
  terms: {
    deadline: FAR,
    payment: { onAccepted: 100, onFulfilled: 900 },
    deliver: [{ tradeSymbol: "IRON_ORE", destinationSymbol: "X1-A-B2", unitsRequired: required, unitsFulfilled: delivered }],
  },
  ...over,
});
// The section words numbers in the reader's locale, so the expectation does too.
const n = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 });
const knob = (name: string, value: number): Knob => ({ name, class: "policy", value, default: value, min: 0, max: 1e6, description: "" });

function mount(
  contracts: Contract[] | null | Promise<never>,
  op: Operator = signedIn([SCOPE_FLEET_CONTROL]),
  prime?: (client: QueryClient) => void,
) {
  vi.spyOn(agentService, "getContracts").mockImplementation(() => contracts as Promise<Contract[] | null>);
  if (!vi.isMockFunction(automationService.getKnobs)) {
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob("contract.minProfitThreshold", 5000), knob("contract.taskWeight", 1)]);
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  prime?.(client);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <AlertBanner />
        <OperatorContext.Provider value={op}>
          <ContractsSection />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
  return { invalidate };
}
const resolved = (contracts: Contract[] | null) => Promise.resolve(contracts) as unknown as Promise<never>;
const history = () => fireEvent.click(screen.getByRole("button", { name: "History" }));
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("accept and fulfill", () => {
  it("Accept sends the contract id and the token, then refreshes contracts and agent", async () => {
    const accept = vi.spyOn(agentService, "acceptContract").mockResolvedValue({} as never);
    const { invalidate } = mount(resolved([contract("OFF00001")]));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => { expect(accept).toHaveBeenCalledWith("OFF00001", "tok"); });
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.contracts() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.agent() });
    });
  });

  it("Fulfill sends the contract id and the token, then refreshes contracts and agent", async () => {
    const fulfill = vi.spyOn(agentService, "fulfillContract").mockResolvedValue({} as never);
    const { invalidate } = mount(resolved([contract("RUN00001", { accepted: true })]));
    fireEvent.click(await screen.findByRole("button", { name: "Fulfill" }));
    await waitFor(() => { expect(fulfill).toHaveBeenCalledWith("RUN00001", "tok"); });
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.contracts() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.agent() });
    });
  });

  it("a rejected Accept raises an alert with the error, a rejected Fulfill falls back to its own text", async () => {
    vi.spyOn(agentService, "acceptContract").mockRejectedValue(new Error("Contract expired"));
    vi.spyOn(agentService, "fulfillContract").mockRejectedValue(new Error(""));
    mount(resolved([contract("OFF00001"), contract("RUN00001", { accepted: true })]));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Contract expired")).toBeTruthy();
    fireEvent.click(button("Fulfill"));
    expect(await screen.findByText("Failed to fulfill contract")).toBeTruthy();
  });

  it("an empty rejection of Accept falls back to its own text", async () => {
    vi.spyOn(agentService, "acceptContract").mockRejectedValue(new Error(""));
    mount(resolved([contract("OFF00001")]));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Failed to accept contract")).toBeTruthy();
  });

  it("Fulfill is disabled with its reason while one unit is short, and enabled once every term is delivered", async () => {
    mount(resolved([contract("RUN00001", { accepted: true }, 9, 10)]));
    const short = await screen.findByRole<HTMLButtonElement>("button", { name: "Fulfill" });
    expect(short.disabled).toBe(true);
    expect(short.title).toBe("Deliver all required cargo first");
    cleanup();
    mount(resolved([contract("RUN00001", { accepted: true }, 10, 10)]));
    const full = await screen.findByRole<HTMLButtonElement>("button", { name: "Fulfill" });
    expect(full.disabled).toBe(false);
    expect(full.title).toBe("");
  });

  it("a contract with no deliver terms counts as delivered", async () => {
    const c = contract("RUN00001", { accepted: true });
    c.terms.deliver = null;
    mount(resolved([c]));
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Fulfill" })).disabled).toBe(false);
  });

  it("without fleet:control both buttons are rendered disabled and say why", async () => {
    mount(resolved([contract("OFF00001"), contract("RUN00001", { accepted: true })]), signedIn([]));
    const accept = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept" });
    expect(accept.disabled).toBe(true);
    expect(accept.title).toBe(NO_CONTROL_SCOPE_REASON);
    expect(button("Fulfill").disabled).toBe(true);
    expect(button("Fulfill").title).toBe(NO_CONTROL_SCOPE_REASON);
  });

  it("while a fulfill is pending both buttons are disabled, and Accept says why", async () => {
    vi.spyOn(agentService, "fulfillContract").mockReturnValue(new Promise(() => undefined));
    mount(resolved([contract("OFF00001"), contract("RUN00001", { accepted: true })]));
    fireEvent.click(await screen.findByRole("button", { name: "Fulfill" }));
    await waitFor(() => { expect(button("Fulfill").disabled).toBe(true); });
    expect(button("Accept").disabled).toBe(true);
    expect(button("Accept").title).toBe("Another contract action is still running");
    expect(button("Fulfill").title).toBe("Another contract action is still running");
  });

  it("while an accept is pending both buttons are disabled", async () => {
    vi.spyOn(agentService, "acceptContract").mockReturnValue(new Promise(() => undefined));
    mount(resolved([contract("OFF00001"), contract("RUN00001", { accepted: true })]));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => { expect(button("Accept").disabled).toBe(true); });
    expect(button("Fulfill").disabled).toBe(true);
    expect(button("Accept").title).toBe("Another contract action is still running");
    expect(button("Fulfill").title).toBe("Another contract action is still running");
  });
});

describe("what the contracts read can answer", () => {
  it("signed out: both views say sign in and no card is drawn, though the cache still holds contracts", async () => {
    mount(resolved([]), signedOut, (client) => { client.setQueryData(queryKeys.contracts(), [contract("OFF00001")]); });
    expect(await screen.findByText("Sign in to see contracts.")).toBeTruthy();
    expect(screen.queryByText("OFF00001")).toBeNull();
    history();
    expect(screen.getByText("Sign in to see contracts.")).toBeTruthy();
    expect(screen.queryByText(/Running \d/)).toBeNull();
  });

  it("loading shows Loading… in both views", async () => {
    mount(new Promise(() => undefined));
    expect(await screen.findByText("Loading…")).toBeTruthy();
    history();
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("a failing read shows its error, and a failed refetch hides the old list", async () => {
    mount(Promise.reject(new Error("gateway down")));
    expect(await screen.findByText("gateway down")).toBeTruthy();
    history();
    expect(screen.getByText("gateway down")).toBeTruthy();
    cleanup();
    vi.restoreAllMocks();
    mount(Promise.reject(new Error("later failure")), signedIn([SCOPE_FLEET_CONTROL]), (client) => {
      client.setQueryData(queryKeys.contracts(), [contract("OFF00001")]);
    });
    expect(await screen.findByText("later failure")).toBeTruthy();
    expect(screen.queryByText("OFF00001")).toBeNull();
  });

  it.each([["an empty list", []], ["a literal null", null]])("%s says No contracts, with what the autopilot does", async (_name, answer) => {
    mount(resolved(answer));
    expect(await screen.findByText("No contracts")).toBeTruthy();
    expect(screen.getByText(/looks for new contracts right before every assignment/)).toBeTruthy();
    history();
    expect(screen.getByText("No contract has finished yet")).toBeTruthy();
    expect(screen.getByText("A row appears when one is fulfilled or expires.")).toBeTruthy();
  });

  it("renders a contract whose terms.deliver is null", async () => {
    const c = contract("OFF00001");
    c.terms.deliver = null;
    mount(resolved([c]));
    expect(await screen.findByText("OFF00001")).toBeTruthy();
  });

  it("only a lapsed offer: says nothing is running or offered, not that there are no contracts", async () => {
    mount(resolved([contract("LAP00001", { deadlineToAccept: "2000-01-01T00:00:00Z" })]));
    expect(await screen.findByText("No contract is running or offered")).toBeTruthy();
    expect(screen.queryByText("No contracts")).toBeNull();
    expect(screen.queryByText("LAP00001")).toBeNull();
  });
});

describe("classification at the shared clock", () => {
  const NOW = Date.parse("2026-12-10T12:00:00Z");
  const all = [
    contract("RUN00001", { accepted: true, terms: { ...contract("x").terms, deadline: "2026-12-10T12:00:40Z" } }),
    contract("OFF00001"),
    contract("FUL00001", { accepted: true, fulfilled: true }),
    contract("EXP00001", { accepted: true, terms: { ...contract("x").terms, deadline: "2026-12-01T00:00:00Z" } }),
    contract("LAP00001", { deadlineToAccept: "2026-12-01T00:00:00Z" }),
  ];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(NOW);
  });

  it("Now holds the running and the offered one, History the fulfilled and the expired, the lapsed offer nowhere", async () => {
    // The same array on every call: only the clock can move a contract.
    mount(resolved(all));
    expect(await screen.findByText("Running 1 · Offered 1")).toBeTruthy();
    expect(screen.getByText("RUN00001")).toBeTruthy();
    expect(screen.getByText("OFF00001")).toBeTruthy();
    expect(screen.queryByText("LAP00001")).toBeNull();
    expect(screen.queryByText("FUL00001")).toBeNull();
    history();
    const table = screen.getByRole("table");
    expect(within(table).getByText("FUL00001")).toBeTruthy();
    expect(within(table).getByText("EXP00001")).toBeTruthy();
    expect(within(table).queryByText("LAP00001")).toBeNull();
    expect(within(table).queryByText("RUN00001")).toBeNull();
  });

  it("moves the running contract to History when the clock passes its deadline, with no new data", async () => {
    mount(resolved(all));
    expect(await screen.findByText("Running 1 · Offered 1")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByText("Running 0 · Offered 1")).toBeTruthy();
    expect(screen.queryByText("RUN00001")).toBeNull();
    history();
    expect(within(screen.getByRole("table")).getByText("RUN00001")).toBeTruthy();
  });
});

describe("History", () => {
  it("lists newest due date first, with what each paid and how it ended", async () => {
    const at = (deadline: string) => ({ ...contract("x").terms, deadline });
    mount(
      resolved([
        contract("OLD00001", { accepted: true, fulfilled: true, terms: at("2026-11-01T00:00:00Z") }),
        contract("NEW00001", { accepted: true, terms: at("2026-12-05T00:00:00Z") }),
      ]),
    );
    await screen.findByText("No contract is running or offered");
    history();
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    const [newest, oldest] = rows.map((r) => within(r));
    if (!newest || !oldest) throw new Error("expected two rows");
    expect(newest.getByText("NEW00001")).toBeTruthy();
    expect(newest.getByText("Expired")).toBeTruthy();
    // Expired: only the payment on acceptance.
    expect(newest.getByText("100")).toBeTruthy();
    expect(oldest.getByText("Fulfilled")).toBeTruthy();
    expect(oldest.getByText(n(1000))).toBeTruthy();
    expect(oldest.getByText(`${n(10)} × IRON_ORE → X1-A-B2`)).toBeTruthy();
  });
});

describe("what the autopilot accepts", () => {
  it("shows both values and a link to the Knobs tab", async () => {
    mount(resolved([]));
    expect(await screen.findByText(`${n(5000)} cr`)).toBeTruthy();
    expect(screen.getByText("Minimum profit to accept")).toBeTruthy();
    expect(screen.getByText("Weight against mining")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Change in Knobs ›" }).getAttribute("href")).toBe("#/autopilot/knobs");
  });

  it("a knob missing from the answer shows —, never an invented 0", async () => {
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob("contract.minProfitThreshold", 5000)]);
    mount(resolved([]));
    expect(await screen.findByText(`${n(5000)} cr`)).toBeTruthy();
    const row = screen.getByText("Weight against mining").closest<HTMLElement>("div");
    if (!row) throw new Error("no knob row");
    expect(within(row).getByText("—")).toBeTruthy();
  });

  it("signed out still shows the values: the read is public", async () => {
    mount(resolved([]), signedOut);
    expect(await screen.findByText(`${n(5000)} cr`)).toBeTruthy();
    expect(screen.getByText("Sign in to see contracts.")).toBeTruthy();
  });

  it("a failing knobs read says so there and still shows the contracts", async () => {
    vi.spyOn(automationService, "getKnobs").mockRejectedValue(new Error("knobs unreachable"));
    mount(resolved([contract("OFF00001")]));
    expect(await screen.findByText("knobs unreachable")).toBeTruthy();
    expect(screen.getByText("OFF00001")).toBeTruthy();
  });
});
