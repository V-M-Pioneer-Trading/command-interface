import type { Contract } from "../../api/agentService";
import type { ContractDecision } from "../../api/automationService";

/** One finished contract: how it ended and what it paid. */
export interface HistoryRow {
  contract: Contract;
  outcome: "fulfilled" | "expired";
  /** Credits: both payments for a fulfilled contract, only the one on acceptance for an expired one. */
  paid: number;
}

export interface ContractGroups {
  /** Accepted, not fulfilled, `terms.deadline` not past; soonest deadline first. */
  running: Contract[];
  /** Not accepted, `deadlineToAccept` not past; soonest first. */
  offered: Contract[];
  /** Fulfilled, or accepted and past its deadline; newest `terms.deadline` first. */
  history: HistoryRow[];
  /** How many contracts the read answered, lapsed offers included: 0 is an empty answer, not a quiet day. */
  total: number;
}

/** A date that does not parse is not past: an unknown is never read as "over". */
const isPast = (iso: string, now: number) => Date.parse(iso) < now;

/** Milliseconds, or `unknown` for a date that does not parse. */
const timeOf = (iso: string, unknown: number) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? unknown : t;
};

const compare = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The one rule that says where a contract belongs at the time `now` (ms): the section, its title strip and the
 * menu's count all read it, so they cannot disagree. A lapsed unaccepted offer belongs nowhere (meta#193 will own it).
 * Pure: the clock is an argument.
 */
export function contractGroups(contracts: readonly Contract[], now: number): ContractGroups {
  const running: Contract[] = [];
  const offered: Contract[] = [];
  const history: HistoryRow[] = [];
  for (const contract of contracts) {
    const { onAccepted, onFulfilled } = contract.terms.payment;
    if (contract.fulfilled) history.push({ contract, outcome: "fulfilled", paid: onAccepted + onFulfilled });
    else if (contract.accepted) {
      if (isPast(contract.terms.deadline, now)) history.push({ contract, outcome: "expired", paid: onAccepted });
      else running.push(contract);
    } else if (!isPast(contract.deadlineToAccept, now)) offered.push(contract);
  }
  running.sort((a, b) => compare(timeOf(a.terms.deadline, Infinity), timeOf(b.terms.deadline, Infinity)) || compare(a.id, b.id));
  offered.sort((a, b) => compare(timeOf(a.deadlineToAccept, Infinity), timeOf(b.deadlineToAccept, Infinity)) || compare(a.id, b.id));
  history.sort(
    (a, b) =>
      compare(timeOf(b.contract.terms.deadline, -Infinity), timeOf(a.contract.terms.deadline, -Infinity)) ||
      compare(a.contract.id, b.contract.id),
  );
  return { running, offered, history, total: contracts.length };
}

/** A date for a card or a row; a string that does not parse is shown as it came, never as "Invalid Date". */
export function formatWhen(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

/** What the autopilot decided, by contract id; `undefined` while the read has no answer (a row is never invented). */
export type DecisionsById = ReadonlyMap<string, ContractDecision> | undefined;

/** The state of a row of the list as a word. `ships` is the running contract's ships, `undefined` when the task read is not answered. */
export function rowWord(kind: "running", ships: readonly string[] | undefined, decision: undefined): "Delivering" | "Waiting" | "Running";
export function rowWord(kind: "offered", ships: undefined, decision: ContractDecision | undefined): "Passed over" | "Offered";
export function rowWord(kind: "running" | "offered", ships: readonly string[] | undefined, decision: ContractDecision | undefined): string {
  if (kind === "offered") return decision?.status === "declined" ? "Passed over" : "Offered";
  if (ships === undefined) return "Running";
  return ships.length > 0 ? "Delivering" : "Waiting";
}

const NOT_EVALUATED = "not evaluated yet";
const NO_VALUE = "—";

export interface Money {
  onAccepted: number;
  onFulfilled: number;
  /** A number the autopilot stored, or words: never 0 for a value nobody read. */
  expectedCost: number | string;
  expectedProfit: number | string;
  /** What the two expected figures cover; absent means the whole contract. */
  covers?: "rest" | "either";
}

/**
 * The service's cost and profit add up to the payment still ahead (meta#607): the whole payment, or once goods were bought
 * the part paid on fulfilling alone, and then they are those of the rest. With nothing paid on accepting the two sums are
 * the same, so an accepted contract may be either.
 */
function coverOf({ onAccepted, onFulfilled }: Contract["terms"]["payment"], row: ContractDecision): Money["covers"] {
  if (row.status !== "accepted" || row.expectedCost === null || row.expectedProfit === null) return undefined;
  if (onAccepted === 0) return "either";
  // Half a credit: the two are floating numbers.
  return Math.abs(row.expectedCost + row.expectedProfit - onFulfilled) < 0.5 ? "rest" : undefined;
}

/**
 * The money of a contract: the terms' payments, and the autopilot's expected cost and profit where it stored them.
 * `flown`: a ship already works it, so a missing row is not a contract still to be evaluated.
 */
export function moneyOf(contract: Contract, decisions: DecisionsById, flown = false): Money {
  const { onAccepted, onFulfilled } = contract.terms.payment;
  if (decisions === undefined) return { onAccepted, onFulfilled, expectedCost: NO_VALUE, expectedProfit: NO_VALUE };
  const row = decisions.get(contract.id);
  if (row === undefined) {
    const none = flown ? NO_VALUE : NOT_EVALUATED;
    return { onAccepted, onFulfilled, expectedCost: none, expectedProfit: none };
  }
  const covers = coverOf(contract.terms.payment, row);
  return {
    ...(covers === undefined ? {} : { covers }),
    onAccepted,
    onFulfilled,
    expectedCost: row.expectedCost ?? NO_VALUE,
    expectedProfit: row.expectedProfit ?? (row.status === "declined" ? "can't be worked" : NO_VALUE),
  };
}

export interface HistoryFacts {
  paid: number;
  delivered: { tradeSymbol: string; destinationSymbol: string; unitsFulfilled: number; unitsRequired: number }[];
  expectedProfit: number | string;
}

/** What a finished contract paid and delivered, and the expected profit only where a row stores one (the real difference comes from the money ledger, not from here). */
export function historyFacts({ contract, paid }: HistoryRow, decisions: DecisionsById): HistoryFacts {
  const profit = decisions?.get(contract.id)?.expectedProfit;
  return {
    paid,
    delivered: (contract.terms.deliver ?? []).map(({ tradeSymbol, destinationSymbol, unitsFulfilled, unitsRequired }) => ({ tradeSymbol, destinationSymbol, unitsFulfilled, unitsRequired })),
    expectedProfit: profit ?? NO_VALUE,
  };
}
