/** The slice of a waypoint the destination rows read. */
export interface HelmWaypoint {
  symbol: string;
  type: string;
  x: number;
  y: number;
  traits: readonly { symbol: string }[];
}

export interface HelmRow {
  symbol: string;
  type: string;
  /** Whole distance units from the ship's waypoint; null while that waypoint is not in the list. */
  distance: number | null;
  /** The waypoint the ship itself is at, docked or in orbit (never set in transit): it cannot be chosen as a destination. */
  here: boolean;
  market: boolean;
  shipyard: boolean;
}

const byNaturalSymbol = (a: { symbol: string }, b: { symbol: string }) =>
  a.symbol.localeCompare(b.symbol, "en", { numeric: true });

/**
 * One row per waypoint of the system, in natural symbol order (A2 before A10), with the real distance from
 * `fromSymbol`; only when `shipAtFrom` is it also marked here. A from-waypoint the list does not contain gives every row a null distance.
 */
export function helmRows(waypoints: readonly HelmWaypoint[], fromSymbol: string, shipAtFrom: boolean): HelmRow[] {
  const from = waypoints.find((w) => w.symbol === fromSymbol);
  return [...waypoints].sort(byNaturalSymbol).map((w) => ({
    symbol: w.symbol,
    type: w.type,
    distance: from ? Math.round(Math.hypot(w.x - from.x, w.y - from.y)) : null,
    here: shipAtFrom && w.symbol === fromSymbol,
    market: w.traits.some((t) => t.symbol === "MARKETPLACE"),
    shipyard: w.traits.some((t) => t.symbol === "SHIPYARD"),
  }));
}

/** Each waypoint type that is present, with how many; alphabetical, so the filter blocks do not move. */
export function typeCounts(rows: readonly HelmRow[]): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.type, (counts.get(row.type) ?? 0) + 1);
  return [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => a.type.localeCompare(b.type));
}
