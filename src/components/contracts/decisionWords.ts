import { ApiError } from "../../api/client";
import { formatNumber } from "../../utils/formatNumber";
import type { ContractDecision, NotAcceptableReason, WaitingReason } from "../../api/automationService";

/** The pure wording of what the autopilot decided about a contract (meta#193). */

/** A table entry for a key the server sent: only the table's own keys answer, never `Object.prototype` members. */
const own = (table: Readonly<Record<string, string>>, key: string): string | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

const NO_MARKET_SENTENCE = "No market sells it or no route reaches it";
const NO_MARKET = NO_MARKET_SENTENCE.toLowerCase();
export const ACCEPTED_REFRESHING_REASON = "Accepted; the list is refreshing";
export const PRESS_UNCONFIRMED_REASON = "The press is not confirmed yet; the autopilot's view of this contract is read again shortly";
export const CHECKING_DECISION_REASON = "Checking what the autopilot decided";
export const DECISIONS_UNAVAILABLE_REASON = "Contract decisions are unavailable; the autopilot's view of this offer is not known. Try again shortly.";

// `reserve-floor` (meta#472) is named here so that the words hold before and after the spec lists it.
const PASSED_OVER: Record<NonNullable<ContractDecision["reason"]> | "reserve-floor", string> = {
  "below-threshold": "Passed over: expected profit below the minimum when it was evaluated",
  unworkable: `Passed over: ${NO_MARKET}`,
  "reserve-floor": "Passed over: it would leave less than the reserve",
};

/** Why the autopilot passed a contract over; a reason this build does not know is shown as sent, never hidden. */
export function passedOverWords(reason: ContractDecision["reason"]): string {
  if (reason === null) return "Passed over";
  // Boundary: the spec's enum is open-ended on the wire (`& { [key: string]: unknown }`), so a newer server can send another value.
  return own(PASSED_OVER, reason) ?? `Passed over: ${reason}`;
}

const NOT_ACCEPTABLE: Record<NotAcceptableReason, string> = {
  "not-workable": NO_MARKET_SENTENCE,
  "contracts-off": "Contracts are switched off (contract.taskWeight is 0)",
  "outcome-pending": "The game has not confirmed the earlier press yet; it is checked again at the next copy check",
};

/** The `title` of a disabled Accept anyway; `undefined` when the offer is acceptable. */
export function notAcceptableWords(decision: ContractDecision): string | undefined {
  if (decision.acceptable) return undefined;
  const reason = decision.notAcceptableReason;
  return reason === null ? "Not acceptable now" : (own(NOT_ACCEPTABLE, reason) ?? `Not acceptable: ${reason}`);
}

/** What says when a put-off contract comes back (meta#607), in one place: true with nothing bought and for a half-bought contract, where only the rest counts. */
export const PUT_OFF_WORDS = {
  card: "Put off because of the price: it can be taken up again once a newer price makes buying worthwhile. If it is not taken up, it runs out at its deadline",
  /** The same for a contract the autopilot accepted itself: one accepted by hand goes before mining whatever it earns. */
  ownCard: "Put off because of the price: it can be taken up again once a newer price makes buying worthwhile, though the autopilot still picks the work that earns more. If it is not taken up, it runs out at its deadline",
  noMarket: "no other market is worth buying from in time",
};

// `put-off` (meta#607) is named here so that the words hold before and after the spec lists it.
type Waiting = WaitingReason | "put-off";

/** What a passed-over offer would lose, said before a press accepts it (meta#607); `undefined` when no loss is expected. */
export function lossWords({ expectedProfit }: ContractDecision): string | undefined {
  if (expectedProfit === null || expectedProfit >= 0) return undefined;
  return `At the prices known when it was evaluated, this contract would lose ${formatNumber(-expectedProfit)} cr`;
}

const WAITING: Record<Waiting, string> = {
  "put-off": PUT_OFF_WORDS.card,
  "reserve-floor": "Waiting: buying the goods would take credits below the reserve floor (credit.reserveFloor)",
  "pinned-away": "Waiting: every ship that could work it is pinned to other work",
  manual: "Waiting: the ships that could work it are under manual control",
  "not-live": "Waiting: the autopilot is not live",
  "not-workable": "Waiting: no market sells the goods or no route reaches them",
};

/** Why an accepted contract has no ship yet; `null` when nothing holds it back. */
export function waitingWords(waiting: Waiting | null, operatorAccepted: boolean): string | null {
  if (waiting === null) return null;
  if (waiting === "put-off" && !operatorAccepted) return PUT_OFF_WORDS.ownCard;
  return own(WAITING, waiting) ?? `Waiting: ${waiting}`;
}

const PRESS_ERRORS: Record<string, string> = {
  expired: "This offer expired.",
  "not-workable": `Not accepted: ${NO_MARKET}.`,
  "contracts-off": "Not accepted: contracts are switched off (contract.taskWeight is 0).",
  refused: "The game refused the contract. The list was read again.",
  "outcome-pending": `${NOT_ACCEPTABLE["outcome-pending"]}.`,
  busy: "Another accept is in progress; try again shortly. No call reached the game.",
  "outcome-unknown": "The game may or may not have accepted it; check Running before pressing again.",
};

/** What an alert says after a failed press. Never invites a blind retry: the list is read again and the button says when it may be pressed. */
export function pressErrorWords(err: Error): string {
  const known = own(PRESS_ERRORS, err.message);
  if (known !== undefined) return known;
  if (err instanceof ApiError && err.status === 503) return "The stored copy is not filled yet; nothing was sent to the game.";
  if (err instanceof ApiError && err.status === 502) return "The press could not be checked; nothing may have reached the game. Check Running before pressing again.";
  return err.message || "Failed to accept the contract";
}
