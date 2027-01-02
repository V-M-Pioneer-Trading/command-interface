import { describe, expect, it } from "vitest";
import type { Contract } from "../../api/agentService";
import type { ContractDecision } from "../../api/automationService";
import { contractGroups, formatWhen, historyFacts, moneyOf, rowWord } from "./contractView";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const PAST = "2026-12-01T00:00:00Z";
const FUTURE = "2026-12-20T00:00:00Z";

const contract = (id: string, over: Partial<Contract> & { deadline?: string; paid?: [number, number] } = {}): Contract => {
  const { deadline = FUTURE, paid = [100, 900], ...rest } = over;
  return {
    id,
    factionSymbol: "COSMIC",
    type: "PROCUREMENT",
    accepted: false,
    fulfilled: false,
    expiration: FUTURE,
    deadlineToAccept: FUTURE,
    terms: { deadline, payment: { onAccepted: paid[0], onFulfilled: paid[1] }, deliver: null },
    ...rest,
  };
};

const ids = (cs: readonly Contract[]) => cs.map((c) => c.id);

describe("contractGroups", () => {
  it("sorts one contract of each kind into its group and drops a lapsed offer", () => {
    const groups = contractGroups(
      [
        contract("running", { accepted: true }),
        contract("offered"),
        contract("fulfilled", { accepted: true, fulfilled: true }),
        contract("expired", { accepted: true, deadline: PAST }),
        contract("lapsed", { deadlineToAccept: PAST }),
      ],
      NOW,
    );
    expect(ids(groups.running)).toEqual(["running"]);
    expect(ids(groups.offered)).toEqual(["offered"]);
    expect(groups.history.map((r) => [r.contract.id, r.outcome])).toEqual([
      ["fulfilled", "fulfilled"],
      ["expired", "expired"],
    ]);
  });

  it("an accepted contract moves to History once its deadline is past, and back out of Now", () => {
    const c = contract("a", { accepted: true, deadline: "2026-12-10T12:00:01Z" });
    expect(ids(contractGroups([c], NOW).running)).toEqual(["a"]);
    const later = contractGroups([c], NOW + 2000);
    expect(later.running).toEqual([]);
    expect(later.history.map((r) => r.outcome)).toEqual(["expired"]);
  });

  it("a deadline equal to now is not past", () => {
    expect(ids(contractGroups([contract("a", { accepted: true, deadline: "2026-12-10T12:00:00Z" })], NOW).running)).toEqual(["a"]);
  });

  it("an unparseable date counts as not past", () => {
    const groups = contractGroups(
      [contract("run", { accepted: true, deadline: "soon" }), contract("offer", { deadlineToAccept: "" })],
      NOW,
    );
    expect(ids(groups.running)).toEqual(["run"]);
    expect(ids(groups.offered)).toEqual(["offer"]);
  });

  it("fulfilled wins over a past deadline, and a fulfilled contract was paid both amounts", () => {
    const [row] = contractGroups([contract("f", { accepted: true, fulfilled: true, deadline: PAST, paid: [100, 900] })], NOW).history;
    expect(row).toMatchObject({ outcome: "fulfilled", paid: 1000 });
  });

  it("an expired contract was paid only what it paid on acceptance", () => {
    const [row] = contractGroups([contract("e", { accepted: true, deadline: PAST, paid: [100, 900] })], NOW).history;
    expect(row).toMatchObject({ outcome: "expired", paid: 100 });
  });

  it("Running sorts by terms.deadline ascending, Offered by deadlineToAccept ascending, ties by id", () => {
    const groups = contractGroups(
      [
        contract("r3", { accepted: true, deadline: "2026-12-30T00:00:00Z" }),
        contract("r2b", { accepted: true, deadline: "2026-12-15T00:00:00Z" }),
        contract("r2a", { accepted: true, deadline: "2026-12-15T00:00:00Z" }),
        contract("o2", { deadlineToAccept: "2026-12-25T00:00:00Z" }),
        contract("o1", { deadlineToAccept: "2026-12-11T00:00:00Z" }),
        contract("o1a", { deadlineToAccept: "2026-12-11T00:00:00Z" }),
      ],
      NOW,
    );
    expect(ids(groups.running)).toEqual(["r2a", "r2b", "r3"]);
    expect(ids(groups.offered)).toEqual(["o1", "o1a", "o2"]);
  });

  it("History is newest first by terms.deadline, ties by id, an unparseable date last", () => {
    const groups = contractGroups(
      [
        contract("old", { accepted: true, fulfilled: true, deadline: "2026-11-01T00:00:00Z" }),
        contract("bad", { accepted: true, fulfilled: true, deadline: "?" }),
        contract("new-b", { accepted: true, fulfilled: true, deadline: "2026-12-05T00:00:00Z" }),
        contract("new-a", { accepted: true, deadline: "2026-12-05T00:00:00Z" }),
      ],
      NOW,
    );
    expect(groups.history.map((r) => r.contract.id)).toEqual(["new-a", "new-b", "old", "bad"]);
  });

  it("does not change the input", () => {
    const input = [contract("b", { accepted: true }), contract("a", { accepted: true })];
    contractGroups(input, NOW);
    expect(ids(input)).toEqual(["b", "a"]);
  });
});

describe("contractGroups total", () => {
  it("counts every contract the read answered, the dropped ones too", () => {
    expect(contractGroups([contract("lapsed", { deadlineToAccept: PAST })], NOW).total).toBe(1);
    expect(contractGroups([], NOW).total).toBe(0);
  });
});

describe("formatWhen", () => {
  it("shows a date that does not parse as it came", () => {
    expect(formatWhen("soon")).toBe("soon");
    expect(formatWhen("")).toBe("");
  });
  it("words a date that parses", () => {
    expect(formatWhen("2026-12-10T12:00:00Z")).toMatch(/2026/);
  });
});

const row = (id: string, over: Partial<ContractDecision> = {}): ContractDecision =>
  ({ contractId: id, status: "declined", payment: 1000, expectedCost: 1200, expectedProfit: -200, reason: "below-threshold", acceptBy: null, acceptable: true, notAcceptableReason: null, operatorAccepted: false, waiting: null, tradeSymbol: "X", destinationWaypoint: "Y", units: 1, ...over });

describe("rowWord", () => {
  it("running: Delivering with a ship, Waiting with none, Running when the read is not answered", () => {
    expect(rowWord("running", ["S-1"], undefined)).toBe("Delivering");
    expect(rowWord("running", [], undefined)).toBe("Waiting");
    expect(rowWord("running", undefined, undefined)).toBe("Running");
  });
  it("offered: Passed over only for a declined row", () => {
    expect(rowWord("offered", undefined, row("a"))).toBe("Passed over");
    expect(rowWord("offered", undefined, row("a", { status: "accepted" }))).toBe("Offered");
    expect(rowWord("offered", undefined, undefined)).toBe("Offered");
  });
});

describe("moneyOf", () => {
  const c = contract("a");
  it("payments come from the terms; cost and profit from a row", () => {
    expect(moneyOf(c, new Map([["a", row("a")]]))).toEqual({ onAccepted: 100, onFulfilled: 900, expectedCost: 1200, expectedProfit: -200 });
  });
  it("a row with null fields: cost dash, profit null on a declined row is can't be worked", () => {
    expect(moneyOf(c, new Map([["a", row("a", { expectedCost: null, expectedProfit: null })]]))).toMatchObject({ expectedCost: "—", expectedProfit: "can't be worked" });
    expect(moneyOf(c, new Map([["a", row("a", { status: "accepted", expectedCost: null, expectedProfit: null })]]))).toMatchObject({ expectedCost: "—", expectedProfit: "—" });
  });
  it("no row, but a ship already flies it: a dash, not \"not evaluated yet\"", () => {
    expect(moneyOf(c, new Map(), true)).toMatchObject({ expectedCost: "—", expectedProfit: "—" });
  });
  it("read answered with no row: not evaluated yet", () => {
    expect(moneyOf(c, new Map())).toMatchObject({ expectedCost: "not evaluated yet", expectedProfit: "not evaluated yet" });
  });
  it("read not answered: a dash, never 0 and never not evaluated", () => {
    expect(moneyOf(c, undefined)).toMatchObject({ expectedCost: "—", expectedProfit: "—" });
  });
});

describe("historyFacts", () => {
  const h = contractGroups([contract("a", { accepted: true, fulfilled: true })], NOW).history[0];
  if (!h) throw new Error("no history row");
  it("paid, and the profit only where a row stores one", () => {
    expect(historyFacts(h, new Map([["a", row("a", { expectedProfit: 300 })]])).expectedProfit).toBe(300);
    expect(historyFacts(h, new Map([["a", row("a", { expectedProfit: null })]])).expectedProfit).toBe("—");
    expect(historyFacts(h, new Map()).expectedProfit).toBe("—");
    expect(historyFacts(h, undefined).expectedProfit).toBe("—");
    expect(historyFacts(h, undefined).paid).toBe(1000);
  });
  it("delivered is units fulfilled of required, per term", () => {
    const c = contract("b", { accepted: true, fulfilled: true });
    c.terms.deliver = [{ tradeSymbol: "IRON_ORE", destinationSymbol: "X1", unitsRequired: 10, unitsFulfilled: 7 }];
    const [t] = historyFacts({ contract: c, outcome: "expired", paid: 100 }, undefined).delivered;
    expect(t).toEqual({ tradeSymbol: "IRON_ORE", destinationSymbol: "X1", unitsFulfilled: 7, unitsRequired: 10 });
  });
});
