import type { Contract } from "../../api/agentService";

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
