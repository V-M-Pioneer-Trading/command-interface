/** Words for the work on a construction site (meta#590), shared by the tab, the Log and the problems. */

const RELEASE_REASONS: ReadonlyMap<unknown, string> = new Map([
  ["site-complete", "the site is finished"],
  ["material-complete", "the site needs no more of it"],
  ["number-lowered", "the number of ships was lowered"],
  ["nothing-to-bring", "there was nothing left for it to bring"],
  ["reserve-floor", "the money above the reserve buys no batch"],
  ["out-of-range", "it cannot fly there and back out"],
  ["refused", "the site did not take it"],
  ["pinned", "it is pinned to other work"],
]);

const WAITING_REASONS: ReadonlyMap<unknown, string> = new Map([
  ["site-not-read", "read the site first"],
  ["no-seller", "no known market sells it"],
  ["reserve-floor", "money above the reserve buys no batch"],
  ["no-ship", "no ship can take it"],
]);

/** Why a ship left a site; `null` for a reason this screen does not know. */
export const releaseWords = (reason: unknown): string | null => RELEASE_REASONS.get(reason) ?? null;

/** Why a place on a site stays empty; `null` for none, and for a reason this screen does not know. */
export const waitingWords = (reason: unknown): string | null => WAITING_REASONS.get(reason) ?? null;
