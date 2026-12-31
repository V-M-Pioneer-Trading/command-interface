import { describe, expect, it } from "vitest";
import type { EventLogEntry } from "../../api/automationService";
import { eventSummary, groupEvents } from "./eventLine";

const event = (id: string, type: string, detail: Record<string, unknown> = {}, occurredAt = "2026-12-10T10:00:00Z"): EventLogEntry => ({
  id,
  type,
  occurredAt,
  detail,
});

describe("eventSummary", () => {
  it("words a mining or none decision from the top of the detail, a contract or scout one from miningDetail", () => {
    const type = "planner_assignment";
    expect(eventSummary(event("1", type, { chosenKind: "mine", shipSymbol: "S-1", miningScore: 12.5 }))).toBe("S-1 · Mining · score 13");
    expect(eventSummary(event("1", type, { chosenKind: "none", shipSymbol: "S-1", miningScore: null }))).toBe("S-1 · No target");
    expect(eventSummary(event("1", type, { chosenKind: "contract", contractScore: 99.5, miningDetail: { shipSymbol: "S-2" } }))).toBe("S-2 · Contract · score 100");
    expect(eventSummary(event("1", type, { chosenKind: "scout", scoutScore: 40.6, scoutWaypoint: "X1-A-M5", miningDetail: { shipSymbol: "S-3" } }))).toBe("S-3 · Scout · X1-A-M5");
    expect(eventSummary(event("1", type, { chosenKind: "scout", miningDetail: { shipSymbol: "S-3" } }))).toBe("S-3 · Scout");
  });

  it("words a contract accepted by hand with its actor, whatever order jsonb stored the keys in", () => {
    const detail = { contractId: "abcdef1234", payment: 100, expectedProfit: -5, by: "operator", actor: "user_1", previousStatus: "declined", gameCall: true };
    expect(eventSummary(event("1", "contract_accepted", detail))).toBe("abcdef12 accepted by user_1");
    expect(eventSummary(event("1", "contract_accepted", { ...detail, actor: null }))).toBe("abcdef12 accepted by operator");
  });

  it("keeps the generic pairs for an accept the autopilot made, and renders a blocked press", () => {
    expect(eventSummary(event("1", "contract_accepted", { contractId: "c1", payment: 100, expectedProfit: 5, by: "autopilot" }))).toBe(
      "contractId: c1, payment: 100, expectedProfit: 5",
    );
    expect(eventSummary(event("1", "contract_accept_blocked", { contractId: "c1", outcome: "unknown", actor: "user_1", attemptedAt: "2026-12-14T10:00:00Z" }))).toBe(
      "contractId: c1, outcome: unknown, actor: user_1",
    );
  });

  it("renders the marker written before an accept call, and one left from before the rename", () => {
    expect(eventSummary(event("1", "contract_accept_attempted", { contractId: "c1", outcome: "started", actor: "user_1", attemptedAt: "2026-12-14T10:00:00Z" }))).toBe(
      "contractId: c1, outcome: started, actor: user_1",
    );
    expect(eventSummary(event("1", "contract_accept_attempted", { contractId: "c1", outcome: "refused", actor: null }))).toBe(
      "contractId: c1, outcome: refused, actor: none",
    );
  });

  it("falls back to pairs for a decision it cannot read", () => {
    expect(eventSummary(event("1", "planner_shadow_assignment", { chosenKind: "teleport", shipSymbol: "S-1" }))).toBe("chosenKind: teleport, shipSymbol: S-1");
    expect(eventSummary(event("1", "planner_shadow_assignment", {}))).toBe("");
  });

  it("shows the first three pairs of any other type as plain words, never JSON", () => {
    expect(eventSummary(event("1", "x", { a: 1, b: null, c: true, d: "never shown" }))).toBe("a: 1, b: none, c: true");
    expect(eventSummary(event("1", "x", { tags: ["p", "q"], list: [{ k: 1 }, { k: 2 }], one: { k: 1 }, many: { a: 1, b: 2 } }))).toBe(
      "tags: p / q, list: 2 items, one: 1 field",
    );
  });

  it("cuts a value at 40 characters with an ellipsis and keeps one of exactly 40", () => {
    expect(eventSummary(event("1", "x", { v: "y".repeat(40) }))).toBe(`v: ${"y".repeat(40)}`);
    expect(eventSummary(event("1", "x", { v: "y".repeat(41) }))).toBe(`v: ${"y".repeat(40)}…`);
  });
});

describe("eventSummary of a contract a ship cannot work (meta#545)", () => {
  const offer = { shipSymbol: "S-1", contractId: "abcdef123456", flightMode: "BURN" };

  it("says which offer a ship left open and in which flight mode", () => {
    expect(eventSummary(event("1", "contract_not_flyable", offer))).toBe(
      "S-1 left contract abcdef12 open: in BURN mode it cannot fly it, would earn too little or would cut into the reserve",
    );
    expect(eventSummary(event("1", "contract_not_flyable", { ...offer, flightMode: undefined }))).toBe(
      "S-1 left contract abcdef12 open: in its flight mode it cannot fly it, would earn too little or would cut into the reserve",
    );
  });

  it("says why no more is bought, also after earlier loads, with the expected arrival and the deadline it carries", () => {
    const at = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    const detail = { shipSymbol: "S-1", contractId: "abcdef123456", arrival: "2026-12-12T14:00:00Z", deadline: "2026-12-12T13:00:00Z" };
    expect(eventSummary(event("1", "contract_deadline_unreachable", detail))).toBe(
      `S-1 buys no more for contract abcdef12: what is still owed cannot be delivered before the deadline (expected last arrival ${at(detail.arrival)}, deadline ${at(detail.deadline)})`,
    );
    expect(eventSummary(event("1", "contract_deadline_unreachable", { ...detail, arrival: "soon" }))).toBe(
      "S-1 buys no more for contract abcdef12: what is still owed cannot be delivered before the deadline",
    );
  });

  it("keeps the generic pairs when the ship or the contract is missing", () => {
    expect(eventSummary(event("1", "contract_not_flyable", { contractId: "c1" }))).toBe("contractId: c1");
    expect(eventSummary(event("1", "contract_deadline_unreachable", { shipSymbol: "S-1" }))).toBe("shipSymbol: S-1");
  });
});

describe("eventSummary of an unclear trade (meta#606)", () => {
  const trade = { shipSymbol: "S-1", tradeSymbol: "IRON", action: "buy", units: 20, unitPrice: 5, contractId: "c1" };

  it("says what is still unknown at the limit", () => {
    expect(eventSummary(event("1", "trade_unclear_limit", trade))).toBe("S-1: still unknown whether the purchase of 20 IRON (price seen: 5 credits) happened");
    expect(eventSummary(event("1", "trade_unclear_limit", { ...trade, action: "sell", unitPrice: null }))).toBe("S-1: still unknown whether the sale of 20 IRON happened");
  });

  it("says how it turned out, with the units that did happen", () => {
    expect(eventSummary(event("1", "trade_unclear_settled", { ...trade, units: 12, happened: true }))).toBe("S-1: the purchase of 12 IRON (price seen: 5 credits) did happen");
    expect(eventSummary(event("1", "trade_unclear_settled", { ...trade, action: "sell", units: 0, happened: false }))).toBe("S-1: the sale of IRON did not happen");
  });

  it("keeps the generic pairs when the ship, the good, the action or the outcome is missing", () => {
    expect(eventSummary(event("1", "trade_unclear_limit", { shipSymbol: "S-1", tradeSymbol: "IRON" }))).toBe("shipSymbol: S-1, tradeSymbol: IRON");
    expect(eventSummary(event("1", "trade_unclear_settled", { shipSymbol: "S-1", tradeSymbol: "IRON", action: "buy" }))).toBe(
      "shipSymbol: S-1, tradeSymbol: IRON, action: buy",
    );
  });
});

describe("groupEvents", () => {
  it("is empty for no events", () => {
    expect(groupEvents([])).toEqual([]);
  });

  it("joins consecutive events of one type and one summary into a run, keyed by its oldest event, with the first and last time and the newest event", () => {
    const [run, ...rest] = groupEvents([
      event("3", "x", { a: 1 }, "2026-12-10T10:00:10Z"),
      event("2", "x", { a: 1 }, "2026-12-10T10:00:05Z"),
      event("1", "x", { a: 1 }, "2026-12-10T10:00:00Z"),
    ]);
    expect(rest).toEqual([]);
    expect(run).toMatchObject({ key: "1", type: "x", count: 3, firstAt: "2026-12-10T10:00:00Z", lastAt: "2026-12-10T10:00:10Z" });
    expect(run?.newest.id).toBe("3");
  });

  it("keeps the key of a run when a newer equal event joins it", () => {
    const old = [event("2", "x"), event("1", "x")];
    expect(groupEvents(old)[0]?.key).toBe("1");
    expect(groupEvents([event("3", "x"), ...old])[0]?.key).toBe("1");
  });

  it("starts a new run at another type, another summary, or an event in between", () => {
    const runs = groupEvents([event("5", "x", { a: 1 }), event("4", "x", { a: 2 }), event("3", "y", { a: 2 }), event("2", "x", { a: 1 }), event("1", "x", { a: 1 })]);
    expect(runs.map((r) => [r.type, r.count])).toEqual([["x", 1], ["x", 1], ["y", 1], ["x", 2]]);
  });

  it("tells equal summaries by the summary, not by the whole detail", () => {
    const runs = groupEvents([
      event("2", "planner_shadow_assignment", { chosenKind: "mine", shipSymbol: "S-1", miningScore: 12.1, candidates: [1] }),
      event("1", "planner_shadow_assignment", { chosenKind: "mine", shipSymbol: "S-1", miningScore: 12.3, candidates: [1, 2] }),
    ]);
    expect(runs).toHaveLength(1);
  });
});

describe("groupEvents ids", () => {
  it("lists every event id of a run, newest first, so an opened run is found again while any of them is in the window", () => {
    const runs = groupEvents([event("4", "x"), event("3", "x"), event("2", "y"), event("1", "x")]);
    expect(runs.map((r) => r.ids)).toEqual([["4", "3"], ["2"], ["1"]]);
  });
});
