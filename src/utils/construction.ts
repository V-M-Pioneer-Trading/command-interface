import type { ConstructionSite } from "../api/navigationService";

/**
 * What the screen knows of one construction site: the read is under way, it failed, nobody has stored the site, or the
 * stored site. Only a stored site has numbers; a finished one is not a state here: its waypoint is no longer under
 * construction at all.
 */
export type SiteRead = { state: "loading" | "failed" | "unstored" } | { state: "stored"; site: ConstructionSite };

export const UNDER_CONSTRUCTION = "Under construction";

/** Whole percent of all required units that are there, rounded down (100 is only ever a finished site); null without a stored site. */
export function percentDone(read: SiteRead): number | null {
  return read.state === "stored" ? percentOf(read.site.materials) : null;
}

/** The same percentage over any list of materials; null when nothing is required. */
export function percentOf(materials: readonly { required: number; fulfilled: number }[]): number | null {
  const required = materials.reduce((sum, m) => sum + m.required, 0);
  if (required <= 0) return null;
  const there = materials.reduce((sum, m) => sum + Math.min(m.required, m.fulfilled), 0);
  // Times 100 first: 1160 / 4000 * 100 is 28.999….
  return Math.floor((there * 100) / required);
}

/** The mark of a waypoint under construction, on the map and in the list. */
export function markWords(read: SiteRead): string {
  const percent = percentDone(read);
  return percent === null ? UNDER_CONSTRUCTION : `${UNDER_CONSTRUCTION} · ${String(percent)} %`;
}

/** Units of `good` the stored site still needs; 0 for a good it does not list, and without a stored site (not known). */
export function stillNeeded(read: SiteRead | undefined, good: string): number {
  if (read?.state !== "stored") return 0;
  const material = read.site.materials.find((m) => m.tradeSymbol === good);
  return material === undefined ? 0 : Math.max(0, material.required - material.fulfilled);
}

/** When the stored numbers were read, against `now` (ms). */
export function readAge(readAt: string, now: number): string {
  const at = Date.parse(readAt);
  if (Number.isNaN(at)) return "Read —";
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "Read just now";
  if (minutes < 60) return `Read ${String(minutes)} min ago`;
  if (minutes < 48 * 60) return `Read ${String(Math.floor(minutes / 60))} h ago`;
  return `Read ${String(Math.floor(minutes / 1440))} d ago`;
}
