import type { TaskKind } from "../../api/automationService";

/** The press's 409 codes (meta#484), in words. */
export const REFUSAL_WORDS: Record<string, string> = {
  disarmed: "The autopilot is not armed.",
  live: "The autopilot is in Live; nothing is assigned by hand.",
  paused: "The autopilot is paused.",
  outdated: "This was out of date: the ship's work changed since it was read.",
  manual: "The ship is in manual control.",
  "unknown-ship": "The ship is not in the stored copy.",
  "already-running": "The ship already runs a confirmed cycle.",
  "system-not-charted": "No map of this system yet.",
  "cannot-do": "The ship cannot do this kind of work.",
  pinned: "The ship is pinned to another kind of work.",
  "proposal-changed": "The proposal changed.",
  "not-offered": "This work is no longer on offer.",
};

/**
 * How a confirmed cycle ended (`cycle_ended`'s outcomes). A failed contract or construction cycle may be a purchase
 * whose outcome is unknown (meta#484): a new cycle is not guaranteed not to buy twice, so it says to look first.
 */
export function endWords(outcome: string | null, kind: TaskKind): string {
  const buys = kind === "contract" || kind === "construction";
  switch (outcome) {
    case "completed":
      return "The confirmed cycle completed.";
    case "failed":
      return buys
        ? "The confirmed cycle failed, possibly with nothing bought. Nothing goes on by itself. Assigning again is a new cycle, which can buy again: check the ship's cargo and the credits first."
        : "The confirmed cycle failed. Nothing goes on by itself; you can assign again.";
    case "taken":
      return "The confirmed cycle ended: the ship was taken into manual control.";
    case "replaced":
      return "The confirmed cycle ended: other work was assigned instead.";
    case "taken-over-by-live":
      return "The confirmed cycle ended: Live took the task over.";
    case "ship-gone":
      return "The confirmed cycle ended: the ship is gone.";
    default:
      // The outcome could not be read: a cycle that buys may have failed with a purchase unknown.
      return buys
        ? "The confirmed cycle ended. Assigning again may buy again: check the ship's cargo and the credits first."
        : "The confirmed cycle ended.";
  }
}
