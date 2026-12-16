import { useSyncExternalStore } from "react";

/**
 * Contracts a hand accept was pressed for whose outcome the screen has not seen yet (meta#193). The backend refuses a
 * repeat press without a game call; this keeps the UI from inviting one.
 *
 * A module value, not state and not the mutation cache: it survives a remount and is not dropped by the cache's gc,
 * for as long as the page is open (tests reset it). A pressed id is held from the click. It is released only when,
 * after the press SETTLED (answer or error), a decisions read that STARTED after that settle has succeeded: a read that
 * began before the settle can finish during the POST and still carry the old row. Order is a counter, not a clock, so
 * two events in one millisecond cannot tie.
 */
let counter = 0;
/** id → the counter value at which its press settled, `null` while the press is still pending. */
const held = new Map<string, number | null>();
let snapshot: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function publish() {
  snapshot = new Set(held.keys());
  listeners.forEach((listener) => { listener(); });
}

/** The press was sent: hold the contract until it settles and a fresh read has succeeded. */
export function holdPress(contractId: string): void {
  held.set(contractId, null);
  publish();
}

/** The press ended, with an answer or an error. Reads that start from here on can release it. */
export function settlePress(contractId: string): void {
  if (held.has(contractId)) held.set(contractId, ++counter);
}

/** A decisions read is starting: the token to give `readSucceeded` when it answers with a list. */
export function startRead(): number {
  return ++counter;
}

/**
 * The hold of a hand-negotiated contract (meta#343): one per agent, released by the CONTRACTS read, not the decisions
 * read. Its id carries this prefix so each read releases only its own holds.
 */
export const NEGOTIATE_HOLD = "negotiate";

/** A read answered with a list: release every settled press of its kind that settled before this read started (`negotiate`: the contracts read's; else the decisions read's). */
export function readSucceeded(startedAt: number, negotiate = false): void {
  let changed = false;
  for (const [id, settledAt] of held) {
    if (id === NEGOTIATE_HOLD !== negotiate) continue;
    if (settledAt !== null && startedAt > settledAt) {
      held.delete(id);
      changed = true;
    }
  }
  if (changed) publish();
}

/** Only for tests: the guard is a module value. */
export function resetPressGuard(): void {
  held.clear();
  counter = 0;
  publish();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** The contracts held now. */
export function usePressGuard(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => snapshot);
}
