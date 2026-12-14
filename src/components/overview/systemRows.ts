import { collator } from "../fleet/fleetView";

/** One row of the Systems tab. */
export interface SystemRow {
  symbol: string;
  home: boolean;
  /** Ships of the operator in it; always 0 for a system that is not charted (it has no ships block either). */
  ships: number;
  /** Charted systems open; a system that is not charted cannot. */
  openable: boolean;
  /** The visible reason a row carries, or null: "not charted yet", or "position not read yet" (a charted system with a null position still opens). */
  note: string | null;
}

export const NOT_CHARTED_NOTE = "not charted yet";
export const NO_POSITION_NOTE = "position not read yet";

/** A known system as a row needs it (structural: the API's type satisfies it). */
interface RowSystem {
  symbol: string;
  charted: boolean;
  x?: number | null | undefined;
  y?: number | null | undefined;
  type?: string | null | undefined;
}

/**
 * The Systems tab's rows, pure: every known system sorted by symbol (numeric, so X1-9 before X1-10), with its ship
 * count, the home mark and the reason a row carries. A system that is not charted is not openable, says so, and shows
 * no ships; a charted system with a null `x`, `y` or `type` stays openable and says its position is not read yet.
 */
export function systemRows(
  systems: readonly RowSystem[],
  ships: readonly { nav: { systemSymbol: string } }[] | undefined,
  home: string | null,
): SystemRow[] {
  const counts = new Map<string, number>();
  for (const { nav } of ships ?? []) counts.set(nav.systemSymbol, (counts.get(nav.systemSymbol) ?? 0) + 1);
  return [...systems]
    .sort((a, b) => collator.compare(a.symbol, b.symbol))
    .map((s) => {
      const placed = s.x != null && s.y != null && s.type != null;
      return {
        symbol: s.symbol,
        home: s.symbol === home,
        ships: s.charted ? (counts.get(s.symbol) ?? 0) : 0,
        openable: s.charted,
        note: !s.charted ? NOT_CHARTED_NOTE : placed ? null : NO_POSITION_NOTE,
      };
    });
}
