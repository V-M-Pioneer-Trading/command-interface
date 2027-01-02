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
import { ApiError } from "../../api/client";
import { automationService, type ContractDecision, type Knob, type NextContract, type ShipTask } from "../../api/automationService";
import { contractEarnings, contractMoney } from "../../testing/earnings";
import { resetPressGuard } from "../../hooks/pressGuard";
import { queryKeys } from "../../hooks/queryKeys";
import { AlertBanner } from "../layout/AlertBanner";
import { ContractsSection } from "./ContractsSection";
import { formatWhen } from "./contractView";
import { goodSprites } from "../../testing/sprites";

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

const decision = (id: string, over: Partial<ContractDecision> = {}): ContractDecision => ({
  contractId: id,
  status: "declined",
  tradeSymbol: "IRON_ORE",
  destinationWaypoint: "X1-A-B2",
  units: 10,
  payment: 1000,
  expectedCost: 1200,
  expectedProfit: -200,
  reason: "below-threshold",
  acceptBy: "2099-01-01T00:00:00Z",
  acceptable: true,
  notAcceptableReason: null,
  operatorAccepted: false,
  waiting: null,
  ...over,
});
/** The decisions read's answer. */
const read = (contracts: ContractDecision[], nextContract?: NextContract) => (nextContract === undefined ? { contracts } : { contracts, nextContract });
const answer = { contractId: "OFF00001", status: "accepted", operatorAccepted: true, gameCall: true } as const;

function mount(
  contracts: Contract[] | Promise<never>,
  op: Operator = signedIn([SCOPE_FLEET_CONTROL]),
  prime?: (client: QueryClient) => void,
  decisions: ContractDecision[] | null | Promise<never> = [],
  tasks: ShipTask[] | null = [],
  nextContract?: NextContract,
) {
  if (!vi.isMockFunction(agentService.getContractEarnings)) vi.spyOn(agentService, "getContractEarnings").mockResolvedValue(contractEarnings());
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() => Promise.resolve(tasks));
  vi.spyOn(automationService, "getContractDecisions").mockImplementation(async () => {
    const rows = await Promise.resolve(decisions);
    return rows === null ? null : read(rows, nextContract);
  });
  vi.spyOn(agentService, "getContracts").mockImplementation(() => contracts as Promise<Contract[]>);
  if (!vi.isMockFunction(automationService.getKnobs)) {
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob("contract.minProfitThreshold", 5000), knob("contract.taskWeight", 1)]);
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  prime?.(client);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const refetch = vi.spyOn(client, "refetchQueries");
  render(tree(client, op));
  return { invalidate, refetch, client };
}
const tree = (client: QueryClient, op: Operator) => (
  <QueryClientProvider client={client}>
    <AlertProvider>
      <AlertBanner />
      <OperatorContext.Provider value={op}>
        <ContractsSection />
      </OperatorContext.Provider>
    </AlertProvider>
  </QueryClientProvider>
);
const resolved = (contracts: Contract[]) => Promise.resolve(contracts) as unknown as Promise<never>;
const history = () => fireEvent.click(screen.getByRole("button", { name: "History" }));
/** The list row of a contract: the card beside it is the picked one's. */
const pick = (id: string) => { fireEvent.click(within(screen.getByRole("list", { name: /^(Contracts now|Finished contracts)$/ })).getByRole("button", { name: new RegExp(id) })); };
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

afterEach(() => {
  cleanup();
  resetPressGuard();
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
    await screen.findByText("RUN00001");
    pick("OFF00001");
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Contract expired")).toBeTruthy();
    pick("RUN00001");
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
    await screen.findByText("RUN00001");
    pick("OFF00001");
    const accept = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept" });
    expect(accept.disabled).toBe(true);
    expect(accept.title).toBe(NO_CONTROL_SCOPE_REASON);
    pick("RUN00001");
    expect(button("Fulfill").disabled).toBe(true);
    expect(button("Fulfill").title).toBe(NO_CONTROL_SCOPE_REASON);
  });

  it("while a fulfill is pending both buttons are disabled, and Accept says why", async () => {
    vi.spyOn(agentService, "fulfillContract").mockReturnValue(new Promise(() => undefined));
    mount(resolved([contract("OFF00001"), contract("RUN00001", { accepted: true })]));
    fireEvent.click(await screen.findByRole("button", { name: "Fulfill" }));
    await waitFor(() => { expect(button("Fulfill").disabled).toBe(true); });
    expect(button("Fulfill").title).toBe("Another contract action is still running");
    pick("OFF00001");
    expect(button("Accept").disabled).toBe(true);
    expect(button("Accept").title).toBe("Another contract action is still running");
  });

  it("while an accept is pending both buttons are disabled", async () => {
    vi.spyOn(agentService, "acceptContract").mockReturnValue(new Promise(() => undefined));
    mount(resolved([contract("OFF00001"), contract("RUN00001", { accepted: true })]));
    await screen.findByText("RUN00001");
    pick("OFF00001");
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => { expect(button("Accept").disabled).toBe(true); });
    expect(button("Accept").title).toBe("Another contract action is still running");
    pick("RUN00001");
    expect(button("Fulfill").disabled).toBe(true);
    expect(button("Fulfill").title).toBe("Another contract action is still running");
  });
});

describe("a declined offer, accepted anyway (meta#193)", () => {
  const offer = () => [contract("OFF00001")];
  const press = async () => { fireEvent.click(await screen.findByRole("button", { name: "Accept anyway" })); };

  it("shows the numbers behind the pass and the reason (A1)", async () => {
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    await screen.findByRole("button", { name: "Accept anyway" });
    const card = screen.getByLabelText("Picked contract");
    expect(within(card).getByText("Paid on accept").nextElementSibling?.textContent).toBe(`${n(100)} cr`);
    expect(within(card).getByText("Paid on fulfil").nextElementSibling?.textContent).toBe(`${n(900)} cr`);
    expect(within(card).queryByText("Payment")).toBeNull();
    expect(within(card).getByText(`${n(1200)} cr`)).toBeTruthy();
    expect(within(card).getByText(`${n(-200)} cr`)).toBeTruthy();
    expect(within(card).getByText("Passed over: expected profit below the minimum when it was evaluated")).toBeTruthy();
    expect(within(card).getByText(/Accept by/)).toBeTruthy();
    expect(within(card).getByText(/Due/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("an unworkable offer says so instead of a profit", async () => {
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001", { reason: "unworkable", expectedCost: null, expectedProfit: null })]);
    expect(await screen.findByText("can't be worked")).toBeTruthy();
    expect(screen.getByText("Passed over: no market sells it or no route reaches it")).toBeTruthy();
  });

  it.each([
    ["reserve-floor", "Passed over: it would leave less than the reserve"],
    ["a-reason-of-tomorrow", "Passed over: a-reason-of-tomorrow"],
  ])("words the decline reason %s", async (reason, words) => {
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001", { reason: reason as "unworkable" })]);
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("sends ONE press to automation-service, never to agent-service, and a second click while it runs sends nothing (A2)", async () => {
    const hand = vi.spyOn(automationService, "acceptContractByHand").mockReturnValue(new Promise(() => undefined));
    const agentAccept = vi.spyOn(agentService, "acceptContract");
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => { expect(btn.disabled).toBe(true); });
    fireEvent.click(btn);
    expect(hand).toHaveBeenCalledTimes(1);
    expect(hand).toHaveBeenCalledWith("OFF00001", "tok");
    expect(agentAccept).not.toHaveBeenCalled();
    expect(btn.title).toBe("Another contract action is still running");
  });

  it("after a success reads the decisions, the contracts, the agent and the ship tasks again", async () => {
    vi.spyOn(automationService, "acceptContractByHand").mockResolvedValue(answer);
    const { invalidate, refetch } = mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    await press();
    await waitFor(() => {
      for (const queryKey of [queryKeys.contracts(), queryKeys.agent(), queryKeys.shipTasks()]) {
        expect(invalidate).toHaveBeenCalledWith({ queryKey });
      }
      expect(refetch).toHaveBeenCalledWith({ queryKey: queryKeys.contractDecisions() });
    });
  });

  it("a 409 expired says so and reads the list again (A4)", async () => {
    vi.spyOn(automationService, "acceptContractByHand").mockRejectedValue(new ApiError(409, "expired"));
    const { invalidate, refetch } = mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    await press();
    expect(await screen.findByText("This offer expired.")).toBeTruthy();
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledWith({ queryKey: queryKeys.contractDecisions() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.contracts() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.agent() });
    });
  });

  it("a 502 says the game may or may not have accepted it and to check Running first", async () => {
    vi.spyOn(automationService, "acceptContractByHand").mockRejectedValue(new ApiError(502, "outcome-unknown"));
    const { refetch } = mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    await press();
    expect(await screen.findByText("The game may or may not have accepted it; check Running before pressing again.")).toBeTruthy();
    await waitFor(() => { expect(refetch).toHaveBeenCalledWith({ queryKey: queryKeys.contractDecisions() }); });
  });

  it("after a 502 whose decisions refresh fails, the pressed contract stays disabled and sends nothing", async () => {
    const hand = vi.spyOn(automationService, "acceptContractByHand").mockRejectedValue(new ApiError(502, "outcome-unknown"));
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
    vi.mocked(automationService.getContractDecisions).mockRejectedValue(new Error("store down"));
    fireEvent.click(btn);
    expect(await screen.findByText(/may or may not have accepted it/)).toBeTruthy();
    await waitFor(() => { expect(vi.mocked(automationService.getContractDecisions).mock.calls.length).toBeGreaterThan(1); });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe("The press is not confirmed yet; the autopilot's view of this contract is read again shortly");
    fireEvent.click(btn);
    expect(hand).toHaveBeenCalledTimes(1);
  });

  describe("the pressed contract stays closed until a read that started after the press settled has succeeded", () => {
    const reason = "The press is not confirmed yet; the autopilot's view of this contract is read again shortly";
    const failed = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

    it("a read that started before the press and finished during the POST does not release it", async () => {
      let answerEarly: (body: ReturnType<typeof read>) => void = () => undefined;
      let failPress: (err: Error) => void = () => undefined;
      const hand = vi.spyOn(automationService, "acceptContractByHand").mockImplementation(() => new Promise((_resolve, reject) => { failPress = reject; }));
      const { client } = mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
      const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
      vi.mocked(automationService.getContractDecisions).mockImplementationOnce(() => new Promise((resolve) => { answerEarly = resolve; }));
      void client.refetchQueries({ queryKey: queryKeys.contractDecisions() });
      await waitFor(() => { expect(vi.mocked(automationService.getContractDecisions)).toHaveBeenCalledTimes(2); });
      fireEvent.click(btn);
      await waitFor(() => { expect(hand).toHaveBeenCalledTimes(1); });
      // The read that began before the press answers while the POST is pending, then the press fails and the refresh fails.
      vi.mocked(automationService.getContractDecisions).mockRejectedValue(new Error("store down"));
      await act(async () => { answerEarly(read([decision("OFF00001")])); await Promise.resolve(); });
      await act(async () => { failPress(new ApiError(502, "outcome-unknown")); await failed(); });
      expect(await screen.findByText(/may or may not have accepted it/)).toBeTruthy();
      await failed();
      expect(btn.disabled).toBe(true);
      expect(btn.title).toBe(reason);
      fireEvent.click(btn);
      expect(hand).toHaveBeenCalledTimes(1);
    });

    it("stays closed after a remount and after the mutation cache dropped the press (the old gc)", async () => {
      const hand = vi.spyOn(automationService, "acceptContractByHand").mockRejectedValue(new ApiError(502, "outcome-unknown"));
      const { client } = mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
      const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
      vi.mocked(automationService.getContractDecisions).mockRejectedValue(new Error("store down"));
      fireEvent.click(btn);
      expect(await screen.findByText(/may or may not have accepted it/)).toBeTruthy();
      await failed();
      cleanup();
      client.getMutationCache().clear();
      render(tree(client, signedIn([SCOPE_FLEET_CONTROL])));
      const again = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
      expect(again.disabled).toBe(true);
      expect(again.title).toBe(reason);
      fireEvent.click(again);
      expect(hand).toHaveBeenCalledTimes(1);
    });

    it("a poll cancelled by another press records nothing: it cannot release the first contract", async () => {
      const hand = vi.spyOn(automationService, "acceptContractByHand");
      hand.mockRejectedValueOnce(new ApiError(502, "outcome-unknown")).mockResolvedValue(answer);
      const { client } = mount(
        [contract("OFF00001"), contract("OFF00002")],
        signedIn([SCOPE_FLEET_CONTROL]),
        undefined,
        [decision("OFF00001"), decision("OFF00002")],
      );
      // One card at a time: each button is found again after its offer is picked (the card is keyed by contract id).
      await screen.findByText("OFF00002");
      const firstButton = async () => { pick("OFF00001"); return screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" }); };
      const secondButton = async () => { pick("OFF00002"); return screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" }); };
      const first = await firstButton();
      // Press 1 fails and its refresh fails: contract 1 is held.
      vi.mocked(automationService.getContractDecisions).mockRejectedValue(new Error("store down"));
      fireEvent.click(first);
      expect(await screen.findByText(/may or may not have accepted it/)).toBeTruthy();
      await failed();
      expect((await firstButton()).disabled).toBe(true);
      // A poll starts after that settle and is still in flight when press 2 settles and cancels it.
      let answerPoll: (body: ReturnType<typeof read>) => void = () => undefined;
      vi.mocked(automationService.getContractDecisions).mockImplementationOnce(() => new Promise((resolve) => { answerPoll = resolve; }));
      void client.refetchQueries({ queryKey: queryKeys.contractDecisions() });
      await waitFor(() => { expect(vi.mocked(automationService.getContractDecisions).mock.calls.length).toBeGreaterThan(3); });
      fireEvent.click(await secondButton());
      await waitFor(() => { expect(hand).toHaveBeenCalledTimes(2); });
      await failed();
      // The cancelled poll still runs to its end with a list that shows contract 1 as declined.
      await act(async () => { answerPoll(read([decision("OFF00001"), decision("OFF00002")])); await failed(); });
      const held = await firstButton();
      expect(held.disabled).toBe(true);
      expect(held.title).toBe(reason);
      // A read that starts after the settle and is accepted releases it.
      vi.mocked(automationService.getContractDecisions).mockResolvedValue(read([decision("OFF00001"), decision("OFF00002")]));
      await act(async () => { await client.refetchQueries({ queryKey: queryKeys.contractDecisions() }); });
      await waitFor(async () => { expect((await firstButton()).disabled).toBe(false); });
    });

    it("a fresh successful read releases it", async () => {
      vi.spyOn(automationService, "acceptContractByHand").mockRejectedValue(new ApiError(502, "outcome-unknown"));
      const { client } = mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
      const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
      vi.mocked(automationService.getContractDecisions).mockRejectedValue(new Error("store down"));
      fireEvent.click(btn);
      expect(await screen.findByText(/may or may not have accepted it/)).toBeTruthy();
      await failed();
      expect(btn.disabled).toBe(true);
      vi.mocked(automationService.getContractDecisions).mockResolvedValue(read([decision("OFF00001")]));
      await act(async () => { await client.refetchQueries({ queryKey: queryKeys.contractDecisions() }); });
      await waitFor(() => { expect(btn.disabled).toBe(false); });
    });
  });

  it("a remount while a press is pending keeps every control disabled and a click sends nothing", async () => {
    const hand = vi.spyOn(automationService, "acceptContractByHand").mockReturnValue(new Promise(() => undefined));
    const { client } = mount([contract("OFF00001"), contract("RUN00001", { accepted: true })], signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    await screen.findByText("RUN00001");
    pick("OFF00001");
    fireEvent.click(await screen.findByRole("button", { name: "Accept anyway" }));
    await waitFor(() => { expect(hand).toHaveBeenCalledTimes(1); });
    cleanup();
    render(tree(client, signedIn([SCOPE_FLEET_CONTROL])));
    // The pick resets with the remount: pick each contract again.
    await screen.findByText("RUN00001");
    pick("OFF00001");
    const again = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
    expect(again.disabled).toBe(true);
    expect(again.title).toBe("Another contract action is still running");
    pick("RUN00001");
    expect(button("Fulfill").disabled).toBe(true);
    pick("OFF00001");
    fireEvent.click(await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" }));
    expect(hand).toHaveBeenCalledTimes(1);
  });

  it("a 409 busy says another accept is in progress and reads the lists again", async () => {
    vi.spyOn(automationService, "acceptContractByHand").mockRejectedValue(new ApiError(409, "busy"));
    const { refetch } = mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    await press();
    expect(await screen.findByText("Another accept is in progress; try again shortly. No call reached the game.")).toBeTruthy();
    await waitFor(() => { expect(refetch).toHaveBeenCalledWith({ queryKey: queryKeys.contractDecisions() }); });
  });

  it("a 409 outcome-pending and a 503 each get their own words, never a retry hint", async () => {
    const hand = vi.spyOn(automationService, "acceptContractByHand").mockRejectedValue(new ApiError(409, "outcome-pending"));
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    await press();
    expect(await screen.findByText(/The game has not confirmed the earlier press yet/)).toBeTruthy();
    cleanup();
    hand.mockRejectedValue(new ApiError(503, "stored copy not filled"));
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    await press();
    expect(await screen.findByText("The stored copy is not filled yet; nothing was sent to the game.")).toBeTruthy();
    expect(screen.queryByText(/try again/i)).toBeNull();
  });

  it.each([
    ["not-workable", "No market sells it or no route reaches it"],
    ["contracts-off", "Contracts are switched off (contract.taskWeight is 0)"],
    ["outcome-pending", "The game has not confirmed the earlier press yet; it is checked again at the next copy check"],
  ] as const)("a %s offer is disabled with its reason in title and sends nothing", async (code, words) => {
    const hand = vi.spyOn(automationService, "acceptContractByHand");
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001", { acceptable: false, notAcceptableReason: code })]);
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe(words);
    fireEvent.click(btn);
    expect(hand).not.toHaveBeenCalled();
  });

  it("without fleet:control the decisions are still read (public), Accept stays disabled with the scope reason (A5)", async () => {
    mount(offer(), signedIn([]));
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept" });
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe(NO_CONTROL_SCOPE_REASON);
    await waitFor(() => { expect(automationService.getContractDecisions).toHaveBeenCalledWith(); });
  });

  it("an offer the autopilot has not looked at keeps today's Accept, through agent-service", async () => {
    const agentAccept = vi.spyOn(agentService, "acceptContract").mockResolvedValue({} as never);
    const hand = vi.spyOn(automationService, "acceptContractByHand");
    mount([contract("OFF00001"), contract("OFF00002")], signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00002")]);
    const plain = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept" });
    await waitFor(() => { expect(plain.disabled).toBe(false); });
    fireEvent.click(plain);
    await waitFor(() => { expect(agentAccept).toHaveBeenCalledWith("OFF00001", "tok"); });
    expect(hand).not.toHaveBeenCalled();
  });

  const unanswered: [string, () => ContractDecision[] | null | Promise<never>][] = [
    ["a failed read", () => Promise.reject(new Error("store down"))],
    ["a 404", () => null],
  ];
  it.each(unanswered)("%s closes Accept with the reason, draws no error and never calls agent-service", async (_name, decisions) => {
    const agentAccept = vi.spyOn(agentService, "acceptContract");
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, decisions());
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept" });
    await waitFor(() => { expect(btn.title).toBe("Contract decisions are unavailable; the autopilot's view of this offer is not known. Try again shortly."); });
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(agentAccept).not.toHaveBeenCalled();
    expect(screen.queryByText("store down")).toBeNull();
  });

  it("a failed background refetch keeps working off the last good data", async () => {
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), (client) => { client.setQueryData(queryKeys.contractDecisions(), read([decision("OFF00001")])); }, Promise.reject(new Error("store down")));
    expect(await screen.findByRole("button", { name: "Accept anyway" })).toBeTruthy();
    await waitFor(() => { expect(automationService.getContractDecisions).toHaveBeenCalled(); });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(button("Accept anyway").disabled).toBe(false);
  });

  it("a row of any status keeps the direct agent-service Accept off: an accepted row is a disabled Accept with its reason", async () => {
    const agentAccept = vi.spyOn(agentService, "acceptContract");
    const hand = vi.spyOn(automationService, "acceptContractByHand");
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001", { status: "accepted", reason: null, acceptBy: null, acceptable: false })]);
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept" });
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe("Accepted; the list is refreshing");
    fireEvent.click(btn);
    expect(agentAccept).not.toHaveBeenCalled();
    expect(hand).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Accept anyway" })).toBeNull();
  });

  it("the button stays disabled until the decisions are read again after a press, and no second POST goes out", async () => {
    const hand = vi.spyOn(automationService, "acceptContractByHand").mockResolvedValue(answer);
    const agentAccept = vi.spyOn(agentService, "acceptContract");
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001")]);
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept anyway" });
    // The read after the press is slow: the old row still says acceptable meanwhile.
    let settle: (body: ReturnType<typeof read>) => void = () => undefined;
    vi.mocked(automationService.getContractDecisions).mockImplementation(() => new Promise((resolve) => { settle = resolve; }));
    fireEvent.click(btn);
    await waitFor(() => { expect(hand).toHaveBeenCalledTimes(1); });
    await waitFor(() => { expect(vi.mocked(automationService.getContractDecisions)).toHaveBeenCalledTimes(2); });
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    await act(async () => { settle(read([decision("OFF00001", { status: "accepted", reason: null, acceptBy: null, acceptable: false })])); await Promise.resolve(); });
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Accept anyway" })).toBeNull(); });
    expect(button("Accept").disabled).toBe(true);
    expect(hand).toHaveBeenCalledTimes(1);
    expect(agentAccept).not.toHaveBeenCalled();
  });

  it("a read that answered with no row for the offer opens the plain Accept", async () => {
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, []);
    await waitFor(() => { expect(button("Accept").disabled).toBe(false); });
  });

  it("until the first decisions read answers, a plain Accept waits and says why", async () => {
    mount(offer(), signedIn([SCOPE_FLEET_CONTROL]), undefined, new Promise(() => undefined));
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Accept" });
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe("Checking what the autopilot decided");
  });
});

describe("why a running contract waits (meta#193)", () => {
  const running = () => [contract("RUN00001", { accepted: true })];

  it("words reserve-floor and the other reasons (A3)", async () => {
    mount(running(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("RUN00001", { status: "accepted", reason: null, acceptBy: null, acceptable: false, waiting: "reserve-floor" })]);
    expect(await screen.findByText("Waiting: buying the goods would take credits below the reserve floor (credit.reserveFloor)")).toBeTruthy();
    cleanup();
    mount(running(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("RUN00001", { status: "accepted", reason: null, acceptBy: null, acceptable: false, waiting: "manual" })]);
    expect(await screen.findByText(/^Waiting: the ships that could work it are under manual control/)).toBeTruthy();
  });

  it("says nothing when nothing holds the contract back", async () => {
    mount(running(), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("RUN00001", { status: "accepted", waiting: null })]);
    await screen.findByRole("button", { name: "Fulfill" });
    expect(screen.queryByText(/^Waiting:/)).toBeNull();
  });
});

describe("a contract and its price (meta#607)", () => {
  const PUT_OFF = "Put off because of the price: it can be taken up again once a newer price makes buying worthwhile, though the autopilot still picks the work that earns more. If it is not taken up, it runs out at its deadline";

  it("says a put-off contract can be taken up again, not that it will be", async () => {
    mount([contract("RUN00001", { accepted: true })], signedIn([SCOPE_FLEET_CONTROL]), undefined, [
      // The spec copy here does not list `put-off` yet.
      decision("RUN00001", { status: "accepted", reason: null, acceptBy: null, acceptable: false, waiting: "put-off" as ContractDecision["waiting"] }),
    ]);
    expect(await screen.findByText(PUT_OFF)).toBeTruthy();
  });

  it("says nothing of other work earning more for a contract accepted by hand, which goes before mining", async () => {
    mount([contract("RUN00001", { accepted: true })], signedIn([SCOPE_FLEET_CONTROL]), undefined, [
      decision("RUN00001", { status: "accepted", reason: null, acceptBy: null, acceptable: false, operatorAccepted: true, waiting: "put-off" as ContractDecision["waiting"] }),
    ]);
    expect(await screen.findByText("Put off because of the price: it can be taken up again once a newer price makes buying worthwhile. If it is not taken up, it runs out at its deadline")).toBeTruthy();
  });

  it("says before a press on Accept anyway that the offer would lose money", async () => {
    mount([contract("OFF00001")], signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001", { expectedProfit: -200 })]);
    expect(await screen.findByText(`At the prices known when it was evaluated, this contract would lose ${n(200)} cr`)).toBeTruthy();
  });

  it.each([0, 300, null])("says nothing of a loss for an expected profit of %s", async (expectedProfit) => {
    mount([contract("OFF00001")], signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001", { expectedProfit })]);
    await screen.findByRole("button", { name: "Accept anyway" });
    expect(screen.queryByText(/would lose/)).toBeNull();
  });
});

describe("what the expected cost and profit cover (meta#607)", () => {
  // Terms: 100 on accepting, 900 on fulfilling. The service's cost and profit add up to the payment still ahead.
  const running = (expectedCost: number, expectedProfit: number, terms?: Partial<Contract>) =>
    mount([contract("RUN00001", { accepted: true, ...terms })], signedIn([SCOPE_FLEET_CONTROL]), undefined, [
      decision("RUN00001", { status: "accepted", reason: null, acceptBy: null, acceptable: false, expectedCost, expectedProfit }),
    ]);
  const note = /already spent/;

  it("says for the rest when they add up to the payment on fulfilling alone: goods were bought", async () => {
    running(300, 600);
    expect(await screen.findByText("Expected cost of the rest")).toBeTruthy();
    expect(screen.getByText("Expected profit of the rest")).toBeTruthy();
    expect(screen.getByText("What was already spent on goods is not counted.")).toBeTruthy();
  });

  it("keeps the plain labels when they add up to the whole payment", async () => {
    running(300, 700);
    expect(await screen.findByText("Expected cost")).toBeTruthy();
    expect(screen.getByText("Expected profit")).toBeTruthy();
    expect(screen.queryByText(note)).toBeNull();
  });

  it("says they may leave out what was spent when nothing is paid on accepting, which hides the difference", async () => {
    running(300, 600, { terms: { deadline: FAR, payment: { onAccepted: 0, onFulfilled: 900 }, deliver: [] } });
    expect(await screen.findByText("Expected cost")).toBeTruthy();
    expect(screen.getByText("If goods were already bought, what they cost may not be counted.")).toBeTruthy();
    expect(screen.queryByText("What was already spent on goods is not counted.")).toBeNull();
  });
});

describe("what the contracts read can answer", () => {
  it("signed out: the cards and the passed-over numbers are drawn from two reads that carry no token", async () => {
    mount(resolved([contract("OFF00001")]), signedOut, undefined, [decision("OFF00001")]);
    expect(await screen.findByText("OFF00001")).toBeTruthy();
    expect(await screen.findByText("Expected profit")).toBeTruthy();
    expect(agentService.getContracts).toHaveBeenCalledWith();
    expect(automationService.getContractDecisions).toHaveBeenCalledWith();
    history();
    expect(screen.queryByText(/Sign in/)).toBeNull();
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

  it.each([["an empty list", []]])("%s says No contracts, and nothing about the autopilot the read did not say", async (_name, answer) => {
    mount(resolved(answer));
    expect(await screen.findByText("No contracts")).toBeTruthy();
    expect(document.querySelector(".lcars-contracts__next")).toBeNull();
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
    const table = screen.getByRole("list", { name: "Finished contracts" });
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
    expect(within(screen.getByRole("list", { name: "Finished contracts" })).getByText("RUN00001")).toBeTruthy();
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
    const rows = within(screen.getByRole("list", { name: "Finished contracts" })).getAllByRole("button");
    expect(rows).toHaveLength(2);
    const [newest, oldest] = rows.map((r) => within(r));
    if (!newest || !oldest) throw new Error("expected two rows");
    expect(newest.getByText("NEW00001")).toBeTruthy();
    expect(newest.getByText("Ran out")).toBeTruthy();
    // Expired: only the payment on acceptance.
    expect(newest.getByText("100")).toBeTruthy();
    expect(oldest.getByText("Fulfilled")).toBeTruthy();
    expect(oldest.getByText(n(1000))).toBeTruthy();
    const terms = rows[1]?.querySelector(".lcars-contracts__row-deliver > span");
    expect(terms?.textContent).toBe(`${n(10)} × IRON_ORE → X1-A-B2`);
    expect(terms && goodSprites(terms)).toEqual(["good-IRON_ORE 24"]);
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
  });

  it("a failing knobs read says so there and still shows the contracts", async () => {
    vi.spyOn(automationService, "getKnobs").mockRejectedValue(new Error("knobs unreachable"));
    mount(resolved([contract("OFF00001")]));
    expect(await screen.findByText("knobs unreachable")).toBeTruthy();
    expect(screen.getByText("OFF00001")).toBeTruthy();
  });
});

const card = () => screen.getByLabelText("Picked contract");
const task = (shipSymbol: string, contractId: string | null) => ({ shipSymbol, contractId }) as ShipTask;
const running = (id: string, over: Partial<Contract> = {}) => contract(id, { accepted: true, ...over }, 4, 10);

describe("the list and the card (meta#403)", () => {
  it("the first row is picked when the view opens: Running first, then Offered", async () => {
    mount(resolved([contract("OFF00001"), running("RUN00001")]));
    await screen.findByText("OFF00001");
    expect(within(card()).getByRole("heading").textContent).toContain("RUN00001");
    expect(within(screen.getByRole("list", { name: "Contracts now" })).getAllByRole("button", { pressed: true })).toHaveLength(1);
  });

  it("a poll that adds an earlier-sorting offer does not change the card", async () => {
    const { client } = mount(resolved([contract("OFF00002", { deadlineToAccept: "2099-01-02T00:00:00Z" })]));
    await screen.findByText("OFF00002");
    act(() => { client.setQueryData(queryKeys.contracts(), [contract("OFF00002", { deadlineToAccept: "2099-01-02T00:00:00Z" }), contract("OFF00001")]); });
    await screen.findByText("OFF00001");
    expect(within(card()).getByRole("heading").textContent).toContain("OFF00002");
  });

  it("a picked contract that leaves the list gives the pick to the first row", async () => {
    const { client } = mount(resolved([contract("OFF00001"), contract("OFF00002", { deadlineToAccept: "2099-01-02T00:00:00Z" })]));
    await screen.findByText("OFF00002");
    pick("OFF00002");
    expect(within(card()).getByRole("heading").textContent).toContain("OFF00002");
    act(() => { client.setQueryData(queryKeys.contracts(), [contract("OFF00001"), contract("OFF00003", { deadlineToAccept: "2099-01-02T00:00:00Z" })]); });
    await screen.findByText("OFF00003");
    expect(within(card()).getByRole("heading").textContent).toContain("OFF00001");
    expect(within(screen.getByRole("list", { name: "Contracts now" })).getAllByRole("button", { pressed: true })).toHaveLength(1);
  });

  it("switching between Now and History opens the new view on its first row", async () => {
    const at = (deadline: string) => ({ ...contract("x").terms, deadline });
    mount(resolved([
      running("RUN00001"), contract("OFF00001"),
      contract("OLD00001", { accepted: true, fulfilled: true, terms: at("2026-11-01T00:00:00Z") }),
      contract("NEW00001", { accepted: true, fulfilled: true, terms: at("2026-12-05T00:00:00Z") }),
    ]));
    await screen.findByText("OFF00001");
    pick("OFF00001");
    history();
    expect(within(card()).getByRole("heading").textContent).toContain("NEW00001");
    pick("OLD00001");
    fireEvent.click(button("Now"));
    expect(within(card()).getByRole("heading").textContent).toContain("RUN00001");
  });

  it("no button or card element survives a pick change", async () => {
    mount(resolved([contract("OFF00001"), contract("OFF00002", { deadlineToAccept: "2099-01-02T00:00:00Z" })]), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("OFF00001"), decision("OFF00002")]);
    const before = await screen.findByRole("button", { name: "Accept anyway" });
    const cardBefore = card();
    pick("OFF00002");
    expect(before.isConnected).toBe(false);
    expect(cardBefore.isConnected).toBe(false);
    expect(screen.getByRole("button", { name: "Accept anyway" })).not.toBe(before);
  });

  it("a disabled button says why as text under it, the same words as its title, tied by aria-describedby", async () => {
    mount(resolved([running("RUN00001")]));
    const btn = await screen.findByRole<HTMLButtonElement>("button", { name: "Fulfill" });
    expect(btn.disabled).toBe(true);
    const text = within(card()).getByText("Deliver all required cargo first");
    expect(btn.title).toBe(text.textContent);
    expect(btn.getAttribute("aria-describedby")).toBe(text.id);
    cleanup();
    mount(resolved([contract("RUN00002", { accepted: true })]));
    const open = await screen.findByRole<HTMLButtonElement>("button", { name: "Fulfill" });
    expect(open.disabled).toBe(false);
    expect(open.getAttribute("aria-describedby")).toBeNull();
    expect(within(card()).queryByText(/first$/)).toBeNull();
  });

  it("the card of an offer with no decision row says not evaluated yet, never 0", async () => {
    mount(resolved([contract("OFF00001")]));
    await screen.findByRole("button", { name: "Accept" });
    expect(within(card()).getAllByText("not evaluated yet")).toHaveLength(2);
    expect(within(card()).queryByText(/^0/)).toBeNull();
    expect(within(card()).getByText(`${n(100)} cr`)).toBeTruthy();
    expect(within(card()).getByText(`${n(900)} cr`)).toBeTruthy();
  });

  it("with the decisions read not answered the money says a dash", async () => {
    mount(resolved([contract("OFF00001")]), signedIn([SCOPE_FLEET_CONTROL]), undefined, null);
    await screen.findByRole("button", { name: "Accept" });
    expect(within(card()).queryByText("not evaluated yet")).toBeNull();
    expect(within(card()).getAllByText("—")).toHaveLength(2);
  });

  describe("who flies a running contract", () => {
    it("the ships of the task read, each a link to its ship, and the row says Delivering", async () => {
      mount(resolved([running("RUN00001")]), signedIn([SCOPE_FLEET_CONTROL]), undefined, [], [task("S-2", "RUN00001"), task("S-1", "RUN00001"), task("S-3", null), task("S-4", "OTHER")]);
      await screen.findByText("RUN00001");
      const links = await within(card()).findAllByRole("link");
      expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["S-2", "#/ship/S-2"], ["S-1", "#/ship/S-1"]]);
      expect(within(screen.getByRole("list", { name: "Contracts now" })).getByText("Delivering")).toBeTruthy();
    });

    it("no ship and nothing holding it back: No ship works it yet, the row says Waiting", async () => {
      mount(resolved([running("RUN00001")]), signedIn([SCOPE_FLEET_CONTROL]), undefined, [decision("RUN00001", { status: "accepted", waiting: null })]);
      await screen.findByText("RUN00001");
      expect(await within(card()).findByText("No ship works it yet")).toBeTruthy();
      expect(within(screen.getByRole("list", { name: "Contracts now" })).getByText("Waiting")).toBeTruthy();
    });

    it("a 404 on the task read is answered: nobody", async () => {
      mount(resolved([running("RUN00001")]), signedIn([SCOPE_FLEET_CONTROL]), undefined, [], null);
      await screen.findByText("RUN00001");
      expect(await within(card()).findByText("No ship works it yet")).toBeTruthy();
    });

    it("a task read that did not answer is a dash and Ship tasks not read, never no ship", async () => {
      mount(resolved([running("RUN00001")]));
      vi.mocked(automationService.getShipTasks).mockRejectedValue(new Error("tasks down"));
      await screen.findByText("RUN00001");
      expect(await within(card()).findByText("Ship tasks not read")).toBeTruthy();
      expect(within(card()).queryByText("No ship works it yet")).toBeNull();
      expect(within(screen.getByRole("list", { name: "Contracts now" })).getByText("Running")).toBeTruthy();
    });

    it("is read only while Now shows a running contract", async () => {
      mount(resolved([contract("OFF00001")]));
      await screen.findByRole("button", { name: "Accept" });
      history();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(automationService.getShipTasks).not.toHaveBeenCalled();
    });
  });

  describe("a press keeps the buttons closed until the contracts were read again", () => {
    it.each([
      ["Fulfill", () => running("RUN00001", { terms: { ...contract("x").terms, deliver: null } }), "fulfillContract", "RUN00001"],
      ["Accept", () => contract("OFF00001"), "acceptContract", "OFF00001"],
    ] as const)("%s", async (name, make, method, id) => {
      vi.spyOn(agentService, method).mockResolvedValue({} as never);
      const { client } = mount(resolved([make()]));
      const btn = await screen.findByRole<HTMLButtonElement>("button", { name });
      await waitFor(() => { expect(btn.disabled).toBe(false); });
      let answer: (c: Contract[]) => void = () => undefined;
      vi.mocked(agentService.getContracts).mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
      fireEvent.click(btn);
      await waitFor(() => { expect(agentService[method]).toHaveBeenCalledWith(id, "tok"); });
      await waitFor(() => { expect(vi.mocked(agentService.getContracts)).toHaveBeenCalledTimes(2); });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(button(name).disabled).toBe(true);
      expect(button(name).title).toBe("Another contract action is still running");
      await act(async () => { answer([make()]); await Promise.resolve(); });
      await waitFor(() => { expect(button(name).disabled).toBe(false); });
      expect(client.isMutating()).toBe(0);
    });
  });

  it("History: the card says what was paid, what was delivered and the expected profit only where one is stored", async () => {
    const at = (deadline: string) => ({ ...contract("x").terms, deadline });
    mount(
      resolved([
        contract("NEW00001", { accepted: true, fulfilled: true, terms: at("2026-12-05T00:00:00Z") }),
        contract("OLD00001", { accepted: true, terms: at("2026-11-01T00:00:00Z") }),
      ]),
      signedIn([SCOPE_FLEET_CONTROL]),
      undefined,
      [decision("NEW00001", { expectedProfit: 300 })],
    );
    await screen.findByText("No contract is running or offered");
    history();
    await waitFor(() => { expect(within(card()).getByText(`${n(300)} cr`)).toBeTruthy(); });
    expect(within(card()).getByText(`${n(1000)} cr`)).toBeTruthy();
    const term = within(card()).getByRole("listitem");
    expect(term.textContent).toBe("IRON_ORE → X1-A-B2: 10/10");
    expect(goodSprites(term)).toEqual(["good-IRON_ORE 24"]);
    expect(within(card()).getByText("Fulfilled")).toBeTruthy();
    pick("OLD00001");
    expect(within(card()).getByText("Ran out")).toBeTruthy();
    expect(within(card()).getByText(`${n(100)} cr`)).toBeTruthy();
    expect(within(card()).getByText("Expected profit").nextElementSibling?.textContent).toBe("—");
    expect(within(card()).queryByText(/profit.*real/i)).toBeNull();
  });
});

describe("what a contract really made (meta#477)", () => {
  const earned = () => vi.spyOn(agentService, "getContractEarnings");
  const value = (name: string) => within(card()).getByText(name).nextElementSibling?.textContent;
  const done = contract("DONE0001", { accepted: true, fulfilled: true });
  const answer = async (...rows: ReturnType<typeof contractMoney>[]) => {
    earned().mockResolvedValue(contractEarnings(...rows));
    const rendered = mount(resolved([done]));
    await screen.findByText("No contract is running or offered");
    history();
    await act(() => new Promise((r) => setTimeout(r, 10)));
    return rendered;
  };

  it("shows paid, spent without a sign and the difference with its sign, beside the expected profit", async () => {
    await answer(contractMoney("DONE0001", -1500, -500));
    expect([value("Paid"), value("Spent"), value("Difference"), value("Expected profit")]).toEqual([`${n(1000)} cr`, `${n(1500)} cr`, "-500 cr", "—"]);
  });

  it("shows 0 spent as 0", async () => {
    await answer(contractMoney("DONE0001", 0, 1000));
    expect([value("Spent"), value("Difference")]).toEqual(["0 cr", `${n(1000)} cr`]);
  });

  it.each([
    ["spending unknown", [contractMoney("DONE0001", null, null)]],
    ["a contract the read does not list", [contractMoney("OTHER001", -5, 5)]],
  ])("is a dash for %s", async (_name, rows) => {
    await answer(...rows);
    expect([value("Paid"), value("Spent"), value("Difference")]).toEqual([`${n(1000)} cr`, "—", "—"]);
  });

  it("goes to a dash when a refetch fails, on History", async () => {
    const { client } = await answer(contractMoney("DONE0001", -1500, -500));
    expect(value("Spent")).toBe(`${n(1500)} cr`);
    earned().mockRejectedValue(new Error("503"));
    await act(() => client.refetchQueries({ queryKey: queryKeys.contractEarnings() }));
    await waitFor(() => { expect(value("Spent")).toBe("—"); });
    expect(value("Difference")).toBe("—");
  });

  it("shows what a running contract has spent so far, no difference, and a dash after a failed refetch", async () => {
    earned().mockResolvedValue(contractEarnings(contractMoney("RUN00001", -250, null)));
    const { client } = mount(resolved([running("RUN00001")]));
    await screen.findByLabelText("Picked contract");
    await waitFor(() => { expect(value("Spent so far")).toBe("250 cr"); });
    expect(within(card()).queryByText("Difference")).toBeNull();
    earned().mockRejectedValue(new Error("503"));
    await act(() => client.refetchQueries({ queryKey: queryKeys.contractEarnings() }));
    await waitFor(() => { expect(value("Spent so far")).toBe("—"); });
  });
});

describe("what the autopilot does about the next contract (meta#512)", () => {
  const asking = (over: Partial<NextContract> = {}): NextContract => ({
    state: "asking",
    reason: null,
    until: null,
    shipSymbol: "S-1",
    waypoint: "X1-A-B2",
    stamp: "4",
    pressable: true,
    ...over,
  });
  const PAUSED = asking({ state: "off", reason: "paused", shipSymbol: null, waypoint: null, pressable: false });
  const open = (next: NextContract | undefined, op = signedIn([SCOPE_FLEET_CONTROL]), contracts: Contract[] = [], rows: ContractDecision[] = []) =>
    mount(resolved(contracts), op, undefined, rows, [], next);
  const assign = () => screen.findByRole<HTMLButtonElement>("button", { name: "Assign" });
  const press = async () => { fireEvent.click(await assign()); };
  const WOULD = "The autopilot would ask for a contract now, with S-1.";
  const OFF = "Contract work is off: the autopilot is paused.";

  it("an empty list says what the autopilot does, a paused one too, from the one decisions read", async () => {
    const send = vi.spyOn(automationService, "askForContract");
    open(PAUSED);
    expect(await screen.findByText(OFF)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "No contracts" })).toBeTruthy();
    expect(screen.queryByText(/looks for new contracts/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(automationService.getContractDecisions).toHaveBeenCalledTimes(1);
  });

  it("contracts off links to the knob", async () => {
    open(asking({ state: "off", reason: "contracts-off", pressable: false }));
    const line = await screen.findByText("Contract work is off (contract.taskWeight is 0).", { exact: false });
    expect(within(line).getByRole("link").getAttribute("href")).toBe("#/autopilot/knobs");
  });

  it("with only history the line stands under No contract is running or offered", async () => {
    open(PAUSED, undefined, [contract("DONE0001", { accepted: true, fulfilled: true })]);
    expect(await screen.findByText(OFF)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "No contract is running or offered" })).toBeTruthy();
  });

  it.each([
    ["missing", undefined],
    ["null", null as unknown as NextContract],
    ["an unknown state", asking({ state: "later" as NextContract["state"] })],
  ])("%s: no line and no button", async (_name, next) => {
    open(next);
    expect(await screen.findByRole("heading", { name: "No contracts" })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(document.querySelector(".lcars-contracts__next")).toBeNull();
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
  });

  it("a failed refetch takes the line away", async () => {
    const { client } = open(PAUSED);
    await screen.findByText(OFF);
    vi.mocked(automationService.getContractDecisions).mockRejectedValue(new Error("store down"));
    await act(async () => { await client.refetchQueries({ queryKey: queryKeys.contractDecisions() }); });
    await waitFor(() => { expect(screen.queryByText(OFF)).toBeNull(); });
  });

  it("Assign sends the ship and the stamp once, and a second press is not possible while unanswered", async () => {
    const send = vi.spyOn(automationService, "askForContract").mockReturnValue(new Promise(() => undefined));
    open(asking());
    expect(await screen.findByText(WOULD)).toBeTruthy();
    const btn = await assign();
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => { expect(btn.disabled).toBe(true); });
    fireEvent.click(btn);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("S-1", "4", "tok");
    expect(btn.title).toBe("The request is not answered yet");
  });

  it("a press still unanswered stays closed after a remount", async () => {
    const send = vi.spyOn(automationService, "askForContract").mockReturnValue(new Promise(() => undefined));
    const { client } = open(asking());
    await press();
    cleanup();
    render(tree(client, signedIn([SCOPE_FLEET_CONTROL])));
    const btn = await assign();
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("after an answer the decisions and the contracts are read again", async () => {
    vi.spyOn(automationService, "askForContract").mockResolvedValue({ contractId: "c-1" });
    const { invalidate, refetch } = open(asking());
    await press();
    await waitFor(() => {
      expect(refetch).toHaveBeenCalledWith({ queryKey: queryKeys.contractDecisions() });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.contracts() });
    });
  });

  it.each([
    [409, "already-sent", /already used/],
    [409, "changed", /things changed/],
    [502, "outcome-unknown", /may or may not have made an offer/],
  ])("a %d %s is said in words and the read is repeated", async (status, code, words) => {
    vi.spyOn(automationService, "askForContract").mockRejectedValue(new ApiError(status, code));
    const { refetch } = open(asking());
    await press();
    expect(await screen.findByText(words)).toBeTruthy();
    await waitFor(() => { expect(refetch).toHaveBeenCalledWith({ queryKey: queryKeys.contractDecisions() }); });
  });

  it.each([
    ["a visitor", signedOut, "Log in to do this"],
    ["a user without fleet:control", signedIn([]), NO_CONTROL_SCOPE_REASON],
  ])("%s reads the line and the button says why it is closed", async (_name, op, reason) => {
    const send = vi.spyOn(automationService, "askForContract");
    open(asking(), op);
    expect(await screen.findByText(WOULD)).toBeTruthy();
    const btn = await assign();
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe(reason);
    fireEvent.click(btn);
    expect(send).not.toHaveBeenCalled();
  });

  it("no button where the read says a press would send nothing", async () => {
    open(asking({ pressable: false }));
    expect(await screen.findByText("The autopilot is asking for a contract, with S-1.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Assign" })).toBeNull();
  });

  const LATER = /The next contract can be requested after/;
  it("a passed-over offer names its accept deadline, and the line goes with the offer", async () => {
    const acceptBy = "2099-01-01T00:00:00Z";
    const { client } = open(PAUSED, undefined, [contract("OFF00001")], [decision("OFF00001", { acceptBy })]);
    expect((await screen.findByText(LATER)).textContent).toBe(`The next contract can be requested after ${formatWhen(acceptBy)}`);
    expect(button("Accept anyway")).toBeTruthy();
    vi.mocked(agentService.getContracts).mockResolvedValue([]);
    await act(async () => { await client.refetchQueries({ queryKey: queryKeys.contracts() }); });
    await waitFor(() => { expect(screen.queryByText(LATER)).toBeNull(); });
  });

  it.each([
    ["no nextContract", undefined, [decision("OFF00001")]],
    ["an offer not passed over", PAUSED, []],
  ])("%s: no such line on the card", async (_name, next, rows) => {
    open(next, undefined, [contract("OFF00001")], rows);
    await screen.findByText("OFF00001");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(screen.queryByText(LATER)).toBeNull();
  });
});
