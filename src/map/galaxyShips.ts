import { GALAXY_NODE_RADIUS_PX } from "./galaxyLayout";
import { BLOCK_GAP_PX, CHIP_HEIGHT_PX, CROWDED_OVER, blockWidthPx, chipWidthPx } from "./shipCrowds";

/** A ship named in full under its system's point. Screen px, `x`/`y` the top-left corner relative to the point. */
export interface NamedShip {
  symbol: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One kind of work at a system with its count (the blocks of "Ships at fleet scale"). Screen px, as `NamedShip`. */
export interface KindBlock {
  kind: string;
  count: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the ships layer draws at one system: its ships named (`CROWDED_OVER` or fewer), else one block per kind. */
export interface SystemShips {
  system: string;
  total: number;
  named: NamedShip[];
  blocks: KindBlock[];
}

/** Symbols sort by number, so SHIP-2 comes before SHIP-10. */
const byNumber = new Intl.Collator("en", { numeric: true }).compare;

/** The gap between the point's edge and what hangs under it, screen px. */
const SHIPS_GAP_PX = 6;
const NAME_GAP_PX = 2;

/**
 * The galaxy's ships layer, pure. For each system in `systems` (the charted ones with a position: a system that is not
 * charted gets none, and a ship in a system with no point is not drawn) a system with `CROWDED_OVER` ships or fewer names
 * them in full, one under the other, and a busier one draws one block per kind of work with its count, in a row, kinds in
 * `kindOrder` (a kind it does not list goes last, by name). Layout is in screen px under the point; the same chip metrics
 * as the system map's crowds (`shipCrowds`). Only the ships already loaded come in: no request is behind it. The result is
 * in symbol order of the systems, whatever the input order.
 *
 * shortcut: a system's ships hang straight under its point and are not kept apart from a neighbour's label or point;
 * upgrade when two nearby systems both carry ships.
 */
export function galaxyShips(
  systems: readonly { symbol: string }[],
  ships: readonly { symbol: string; nav: { systemSymbol: string } }[],
  kindOf: (shipSymbol: string) => string,
  kindOrder: readonly string[],
): SystemShips[] {
  const rank = (kind: string): number => {
    const at = kindOrder.indexOf(kind);
    return at === -1 ? kindOrder.length : at;
  };
  const top = GALAXY_NODE_RADIUS_PX + SHIPS_GAP_PX;
  const out: SystemShips[] = [];
  for (const { symbol: system } of [...systems].sort((a, b) => byNumber(a.symbol, b.symbol))) {
    const here = ships.filter((s) => s.nav.systemSymbol === system).map((s) => s.symbol).sort(byNumber);
    if (here.length === 0) continue;
    if (here.length <= CROWDED_OVER) {
      const named = here.map((symbol, i): NamedShip => {
        const w = chipWidthPx(symbol);
        return { symbol, kind: kindOf(symbol), x: -w / 2, y: top + i * (CHIP_HEIGHT_PX + NAME_GAP_PX), w, h: CHIP_HEIGHT_PX };
      });
      out.push({ system, total: here.length, named, blocks: [] });
      continue;
    }
    const counts = new Map<string, number>();
    for (const symbol of here) counts.set(kindOf(symbol), (counts.get(kindOf(symbol)) ?? 0) + 1);
    const kinds = [...counts].sort(([ka], [kb]) => rank(ka) - rank(kb) || byNumber(ka, kb));
    const widths = kinds.map(([, n]) => blockWidthPx(n));
    const row = widths.reduce((sum, w) => sum + w, 0) + BLOCK_GAP_PX * (kinds.length - 1);
    let x = -row / 2;
    const blocks = kinds.map(([kind, count], i): KindBlock => {
      const w = widths[i] ?? 0;
      const block = { kind, count, x, y: top, w, h: CHIP_HEIGHT_PX };
      x += w + BLOCK_GAP_PX;
      return block;
    });
    out.push({ system, total: here.length, named: [], blocks });
  }
  return out;
}
