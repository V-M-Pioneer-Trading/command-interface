import { collator } from "../fleet/fleetView";

/**
 * The system `#/overview` opens the map on: the one with the most of the operator's ships; a tie goes to the home
 * system (the one the headquarters is in), then to symbol order. With no ships to count (signed out, a failed or an
 * empty read) it is the home system, and `null` when that is not known either. Pure: it makes no read.
 */
export function mapSystem(ships: readonly { nav: { systemSymbol: string } }[] | undefined, home: string | null): string | null {
  const counts = new Map<string, number>();
  for (const { nav } of ships ?? []) counts.set(nav.systemSymbol, (counts.get(nav.systemSymbol) ?? 0) + 1);
  const most = Math.max(0, ...counts.values());
  if (most === 0) return home;
  const leaders = [...counts].filter(([, n]) => n === most).map(([symbol]) => symbol);
  if (home !== null && leaders.includes(home)) return home;
  return leaders.sort((a, b) => collator.compare(a, b))[0] ?? home;
}
