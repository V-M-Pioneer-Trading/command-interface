import type { NextContract } from "../../api/automationService";
import { ApiError } from "../../api/client";
import { formatWhen } from "./contractView";

/** The pure wording of what the autopilot does about the next contract (`nextContract` of the decisions read, meta#512). */

export interface NextContractLine {
  text: string;
  /** Contract work is off by the knob: the line links to it. */
  knobs?: true;
  /** A press would send the request (`pressable`): what it sends back. */
  assign?: { shipSymbol: string; stamp: string };
}

/** A table entry for a key the server sent: only the table's own keys answer, never `Object.prototype` members. */
const own = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

const OFF: Record<string, NextContractLine> = {
  "contracts-off": { text: "Contract work is off (contract.taskWeight is 0).", knobs: true },
  disarmed: { text: "Contract work is off: the autopilot is switched off." },
  paused: { text: "Contract work is off: the autopilot is paused." },
  aborted: { text: "Contract work is off: the autopilot was aborted." },
};

const NO_SHIP = "Waiting: no ship at a place with a faction.";

/** `ship` and `place` fall back to words: the read sends both with these reasons. */
const WAITING_FOR_SHIP: Record<string, (ship: string, place: string) => string> = {
  "on-the-way": (ship, place) => `${NO_SHIP} ${ship} is on the way to ${place}.`,
  "after-its-stop": (ship, place) => `${NO_SHIP} ${ship} goes to ${place} after its current stop.`,
  "needs-detour": (ship, place) => `${NO_SHIP} ${ship} would have to fly to ${place}; in Shadow the autopilot does not send it.`,
  "no-free-ship": () => `${NO_SHIP} No ship can be sent to one.`,
  "no-faction-waypoint": () => "Waiting: no place with a faction is known in the fleet's systems.",
};

const afterCheck = (first: string, until: string | null) =>
  `${first} Waiting ${until === null ? "" : `until ${formatWhen(until)} and `}for the next copy check.`;

const WAITING_AFTER_REQUEST: Record<string, (until: string | null) => string> = {
  refused: (until) =>
    `The game refused the last request.${until === null ? "" : ` The next contract can be requested after ${formatWhen(until)}.`}`,
  "outcome-unknown": (until) => afterCheck("The last request got no clear answer.", until),
  "offer-not-stored": (until) => afterCheck("The game made an offer that is not stored yet.", until),
};

const STATES: Record<NextContract["state"], (next: NextContract) => NextContractLine | undefined> = {
  off: ({ reason }) => own(OFF, reason ?? ""),
  running: ({ until }) => ({ text: until === null ? "A contract is running." : `A contract is running until ${formatWhen(until)}.` }),
  offered: ({ until }) => ({ text: until === null ? "An offer is open." : `An offer is open until ${formatWhen(until)}.` }),
  asking: ({ shipSymbol, stamp, pressable }) => {
    // Pressable is armed Shadow; else the autopilot asks itself (Live), or a request is under way.
    if (shipSymbol === null) return { text: "The autopilot is asking for a contract." };
    return pressable
      ? { text: `The autopilot would ask for a contract now, with ${shipSymbol}.`, assign: { shipSymbol, stamp } }
      : { text: `The autopilot is asking for a contract, with ${shipSymbol}.` };
  },
  "waiting-for-ship": ({ reason, shipSymbol, waypoint }) => {
    const words = own(WAITING_FOR_SHIP, reason ?? "");
    return words && { text: words(shipSymbol ?? "A ship", waypoint ?? "a place with a faction") };
  },
  "waiting-after-request": ({ reason, until }) => {
    const words = own(WAITING_AFTER_REQUEST, reason ?? "");
    return words && { text: words(until) };
  },
  unknown: ({ reason }) =>
    reason === "stores-unreadable" ? { text: "The autopilot cannot tell right now: its stored data cannot be read." } : undefined,
};

/**
 * The line for an answered state; `undefined` for no answer and for a state or reason this build does not know (the
 * spec's enums are open on the wire), so nothing is ever made up.
 */
export function nextContractLine(next: NextContract | undefined): NextContractLine | undefined {
  if (!next) return undefined;
  return own<(n: NextContract) => NextContractLine | undefined>(STATES, next.state)?.(next);
}

/** Whether the read said what the autopilot does, in words this build knows. */
export const isAnswered = (next: NextContract | undefined): boolean => nextContractLine(next) !== undefined;

const READ_AGAIN = "The contracts were read again.";

const MAYBE_SENT = "The game may or may not have made an offer; check Offered before pressing again.";

const ASK_ERRORS: Record<string, string> = {
  disarmed: "Nothing was sent: the autopilot is switched off.",
  paused: "Nothing was sent: the autopilot is paused.",
  live: "Nothing was sent: the autopilot is Live and asks by itself.",
  "already-sent": `Nothing was sent: this press was already used. ${READ_AGAIN}`,
  changed: `Nothing was sent: things changed since this was read. ${READ_AGAIN}`,
  refused: `The game refused the request. ${READ_AGAIN}`,
  "outcome-unknown": MAYBE_SENT,
  "a store the press reads did not answer": "Nothing was sent: the stored data did not answer.",
  "the stored copy does not exist yet; try again shortly": "Nothing was sent: the stored copy is not filled yet.",
  "the authentication service could not process this request": "Nothing was sent: the authentication service could not process this request.",
};

/** What an alert says after a failed press. */
export function askErrorWords(err: Error): string {
  const known = own(ASK_ERRORS, err.message);
  if (known !== undefined) return known;
  // The service words its own 502 and 503 (above). Any other is a gateway or a deploy: the request may have gone out.
  if (err instanceof ApiError && [502, 503, 504].includes(err.status)) return MAYBE_SENT;
  return err.message || "Failed to ask for a contract";
}
