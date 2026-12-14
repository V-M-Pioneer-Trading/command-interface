import { collator } from "../fleet/fleetView";

/**
 * The system `#/overview` opens the map on, among the KNOWN systems only (`known`: charted on the list, or its own
 * waypoint read answered): the one with the most of the operator's ships, a tie to the first symbol in ascending order
 * (the home system gets no preference). With no ship in a known system it is the first known system by symbol. With no
 * known system at all it is `fallback` (the caller passes the home system only when the list could not be read, else
 * null), and `null` means the galaxy level. Pure: it makes no read.
 */
export function mapSystem(
  ships: readonly { nav: { systemSymbol: string } }[] | undefined,
  known: ReadonlySet<string>,
  fallback: string | null,
): string | null {
  const counts = new Map<string, number>();
  for (const { nav } of ships ?? []) {
    if (known.has(nav.systemSymbol)) counts.set(nav.systemSymbol, (counts.get(nav.systemSymbol) ?? 0) + 1);
  }
  const most = Math.max(0, ...counts.values());
  const pool = most === 0 ? [...known] : [...counts].filter(([, n]) => n === most).map(([symbol]) => symbol);
  return pool.sort((a, b) => collator.compare(a, b))[0] ?? fallback;
}
