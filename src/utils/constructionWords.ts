/** Words for the work on a construction site (meta#590), shared by the tab, the Log and the problems. */

// `nothing-to-bring` is sent with material still needed too (site unread, material held back, no price, hold full, the
// rest taken by other ships, an unclear purchase): only what is true of all is said. `refused` is the site here.
const RELEASE_REASONS: ReadonlyMap<unknown, string> = new Map([
  ["site-complete", "the site is finished"],
  ["material-complete", "the site needs no more of it"],
  ["number-lowered", "the number of ships was lowered"],
  ["nothing-to-bring", "no further purchase was possible for it"],
  ["reserve-floor", "the money above the reserve buys no batch"],
  ["out-of-range", "it cannot fly there and back out"],
  ["refused", "the site did not take it"],
  ["pinned", "it is pinned to other work"],
]);

const WAITING_REASONS: ReadonlyMap<unknown, string> = new Map([
  ["site-not-read", "read the site first"],
  ["no-seller", "no known market sells it"],
  ["reserve-floor", "the money above the reserve does not cover a load yet"],
  ["no-ship", "no ship can take it"],
]);

/** Why a ship left a site; `null` for a reason this screen does not know. */
export const releaseWords = (reason: unknown): string | null => RELEASE_REASONS.get(reason) ?? null;

/** Why a purchase was skipped: as leaving, but here it is the market that refused. */
export const skipWords = (reason: unknown): string | null => (reason === "refused" ? "the market refused the next purchase" : releaseWords(reason));

/**
 * Why a place on a site stays empty; `null` for none, and for a reason this screen does not know. A site already read
 * is "not read" too when a material is held back until the next read.
 */
export const waitingWords = (reason: unknown, siteRead: boolean): string | null =>
  reason === "site-not-read" && siteRead ? "read the site again first" : (WAITING_REASONS.get(reason) ?? null);
