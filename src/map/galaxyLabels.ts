import { bySymbol } from "./galaxyLayout";
import type { SystemShips } from "./galaxyShips";

/** Screen px. A name's plate starts this far under its system's centre, clear of the home ring. */
export const NAME_TOP_PX = 16;
export const NAME_FONT_PX = 13;
export const NAME_HEIGHT_PX = 17;
export const NOTE_FONT_PX = 11;
export const NOTE_HEIGHT_PX = 14;
/** The gap between the plates and the ships under them. */
export const SHIPS_GAP_PX = 4;

// A plate is sized from its text's length, as the ship chips are (no text can be measured in an SVG without a DOM).
const NAME_CHAR_PX = 6;
const NOTE_CHAR_PX = 5.3;
const PLATE_PAD_PX = 5;
/** What a neighbour keeps clear: the point with its dark edge, and on the home system its ring. */
const POINT_CLEAR_PX = 10;
const HOME_CLEAR_PX = 12;

export const nameWidthPx = (name: string): number => name.length * NAME_CHAR_PX + PLATE_PAD_PX * 2;
export const noteWidthPx = (note: string): number => note.length * NOTE_CHAR_PX + PLATE_PAD_PX * 2;

export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface GalaxyLabelSystem {
  symbol: string;
  /** The point, base coordinates (screen px at scale 1). */
  x: number;
  y: number;
  /** The name as written, "· home" included. */
  label: string;
  /** A system that is not charted has a second line under its name. */
  charted: boolean;
  home: boolean;
  ships: SystemShips | undefined;
}

export interface GalaxyLabel {
  /** Under the point, over it when the place under it is taken, or left out when both are. */
  side: "below" | "above" | "none";
  /** False: the ships are left out, for want of room. */
  ships: boolean;
  /** What moves the whole stack from under the point to where it is drawn. */
  dy: number;
  /** What it covers, in screen px at this scale with no pan; empty when left out. */
  rects: Rect[];
}

/** The stack as drawn under a point, relative to it. */
function stack(s: GalaxyLabelSystem, withShips: boolean): Rect[] {
  const centred = (w: number, y0: number, h: number): Rect => ({ x0: -w / 2, x1: w / 2, y0, y1: y0 + h });
  const rects = [centred(nameWidthPx(s.label), NAME_TOP_PX, NAME_HEIGHT_PX)];
  if (!s.charted) rects.push(centred(noteWidthPx("not charted"), NAME_TOP_PX + NAME_HEIGHT_PX, NOTE_HEIGHT_PX));
  if (withShips && s.ships) {
    for (const b of [...s.ships.named, ...s.ships.blocks]) rects.push({ x0: b.x, x1: b.x + b.w, y0: b.y, y1: b.y + b.h });
  }
  return rects;
}

const overlap = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * Where each system's name (and ships) goes so that no name covers another one or a neighbour's point, pure. The home
 * system is placed first, then the one last shown, then by the number of ships, then charted before not, then by symbol.
 * Each takes the first free place: under its point, over it, under without its ships, over without them; else it is left
 * out (it shows on hover and focus). Panning changes nothing, so only `scale` counts; zooming in makes room.
 */
export function placeGalaxyLabels(systems: readonly GalaxyLabelSystem[], scale: number, shown: string | null): Map<string, GalaxyLabel> {
  const points = systems.map((s) => {
    const r = s.home ? HOME_CLEAR_PX : POINT_CLEAR_PX;
    return { symbol: s.symbol, x0: s.x * scale - r, x1: s.x * scale + r, y0: s.y * scale - r, y1: s.y * scale + r };
  });
  const ordered = [...systems].sort(
    (a, b) =>
      Number(b.home) - Number(a.home) ||
      Number(b.symbol === shown) - Number(a.symbol === shown) ||
      (b.ships?.total ?? 0) - (a.ships?.total ?? 0) ||
      Number(b.charted) - Number(a.charted) ||
      bySymbol(a.symbol, b.symbol),
  );
  const taken: Rect[] = [];
  const out = new Map<string, GalaxyLabel>();
  for (const s of ordered) {
    let placed: GalaxyLabel = { side: "none", ships: true, dy: 0, rects: [] };
    for (const withShips of s.ships ? [true, false] : [true]) {
      const under = stack(s, withShips);
      const bottom = Math.max(...under.map((r) => r.y1));
      for (const side of ["below", "above"] as const) {
        const dy = side === "below" ? 0 : -(NAME_TOP_PX + bottom);
        const rects = under.map((r) => ({ x0: r.x0 + s.x * scale, x1: r.x1 + s.x * scale, y0: r.y0 + dy + s.y * scale, y1: r.y1 + dy + s.y * scale }));
        const free = rects.every((r) => !taken.some((t) => overlap(r, t)) && !points.some((p) => p.symbol !== s.symbol && overlap(r, p)));
        if (!free) continue;
        placed = { side, ships: withShips, dy, rects };
        break;
      }
      if (placed.side !== "none") break;
    }
    taken.push(...placed.rects);
    out.set(s.symbol, placed);
  }
  return out;
}
