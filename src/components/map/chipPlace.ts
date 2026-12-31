/**
 * Where a ship's name chip lies, and where the words of the places do: pure geometry in base units, shared by
 * `ShipLayer` (which draws the chip), `LabelLayer` (which draws the words) and `SystemCanvas` (which picks a chip's
 * side so it meets no words).
 */

import { iconLocalSize, screenToLocal } from "../../map/viewport";
import { CHIP_GAP_PX, CHIP_HEIGHT_PX, CROWD_PICKED_PX, CROWD_SPRITE_PX, chipWidthPx, drawsBig, numberOf, type Arranged, type Box, type Crowd } from "../../map/shipCrowds";
import { paintedExtent, shipDrawing, type Extent } from "../../map/sprites/ships";
import { waypointBaseSize } from "../../map/sprites/registry";
import { shortSymbol, systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import type { LayoutNode, ShipPosition } from "../../map/systemLayout";
import type { Ship } from "../../api/agentService";

export const LABEL_FONT_PX = 10;
export const LABEL_GAP_PX = 4;
/** A construction line under the label sits this many font sizes below the one above. */
export const LABEL_LINE = 1.15;
// The label face is condensed: no letter of a label is wider than this on average, the outline included.
const LABEL_CHAR_PX = 5.5;

/** -1 left of the ship, 1 right of it, 0 under it. */
export type ChipSide = -1 | 0 | 1;

/** Where a chip went to clear the words: its side, and for one under its ship how much farther down (base units). */
export interface ChipMove {
  side: ChipSide;
  drop: number;
}

export const labelText = (symbol: string): string => shortSymbol(symbol, systemSymbolFromWaypoint(symbol) ?? "");
/** "Under construction" over "40 %": on one line it is cut off at the edge of the fitted map. */
export const markLines = (mark: string): string[] => mark.split(" · ");

/** How large a ship is drawn: the sprite, the side of its square, and half the length of its hull. */
export function drawnShip(ship: Ship, compact: boolean, picked: boolean, scale: number) {
  const big = drawsBig(compact, picked, scale);
  const art = shipDrawing(ship, big);
  // On a ring: the small size, or for the picked ship the one size of its big view there.
  const ringPx = big ? CROWD_PICKED_PX : CROWD_SPRITE_PX;
  const hull = compact ? screenToLocal(ringPx, scale) : iconLocalSize(art.hullPx, scale);
  return { big, art, size: hull * (art.drawPx / art.hullPx), half: hull / 2 };
}

/** A ship's chip: its words, and what it stays outside of round the ship's centre. */
export function chipOf({ ship, pos, label, compact }: Arranged<Ship>, picked: boolean, scale: number) {
  const { big, art, size, half } = drawnShip(ship, compact, picked, scale);
  // What the chip stays clear of: the hull's square (its rings go round it), and whatever the big view paints past it.
  const painted = big ? paintedExtent(art.id, size, pos.angle) : undefined;
  const clear: Extent = {
    left: Math.min(-half, painted?.left ?? 0),
    right: Math.max(half, painted?.right ?? 0),
    top: Math.min(-half, painted?.top ?? 0),
    bottom: Math.max(half, painted?.bottom ?? 0),
  };
  return { text: label === "full" ? ship.symbol : numberOf(ship.symbol), clear };
}

/** The side of the chip beside a ship: away from its body, unless it would leave the canvas there (then under it). */
export function chipSide(pos: ShipPosition, clear: Extent, chipPx: number, scale: number, span: { left: number; right: number } | undefined): ChipSide {
  const side = pos.side ?? 1;
  const end = pos.x + (side > 0 ? clear.right : clear.left) + side * screenToLocal(CHIP_GAP_PX * 2 + chipPx, scale);
  return span && (end < span.left || end > span.right) ? 0 : side;
}

/** The chip's centre and size in the ship group's own coordinates: above a ship on a ring, else on its `side`. */
export function chipRect(text: string, clear: Extent, scale: number, picked: boolean, onRing: boolean, side: ChipSide, drop = 0) {
  const width = screenToLocal(chipWidthPx(text), scale);
  const height = screenToLocal(CHIP_HEIGHT_PX, scale);
  // The picked ship's ring reaches past its hull: a chip beside it keeps clear of the ring too.
  const gap = screenToLocal(picked && !onRing ? CHIP_GAP_PX * 2 : CHIP_GAP_PX, scale);
  const x = onRing || side === 0 ? 0 : (side > 0 ? clear.right : clear.left) + side * (gap + width / 2);
  const y = onRing ? clear.top - gap - height / 2 : side === 0 ? clear.bottom + gap + height / 2 + drop : 0;
  return { x, y, width, height };
}

const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const around = (x: number, y: number, halfWidth: number, halfHeight: number): Box => ({ left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight });

/** The box of each line of words under the given places, as `LabelLayer` sets them. */
export function labelBoxes(nodes: readonly LayoutNode[], scale: number, marks: ReadonlyMap<string, string> | undefined): Box[] {
  const font = screenToLocal(LABEL_FONT_PX, scale);
  return nodes.flatMap((node) => {
    const first = node.y + iconLocalSize(waypointBaseSize(node.type), scale) / 2 + screenToLocal(LABEL_GAP_PX, scale) + font;
    const mark = marks?.get(node.symbol);
    const lines = [labelText(node.symbol), ...(mark === undefined ? [] : markLines(mark))];
    return lines.map((line, i) => {
      const baseline = first + i * LABEL_LINE * font;
      const half = screenToLocal(line.length * LABEL_CHAR_PX, scale) / 2;
      return { left: node.x - half, right: node.x + half, top: baseline - font * 1.18, bottom: baseline + font * 0.35 };
    });
  });
}

/** The box of each place's icon. */
export const bodyBoxes = (nodes: readonly LayoutNode[], scale: number): Box[] =>
  nodes.map((node) => {
    const half = iconLocalSize(waypointBaseSize(node.type), scale) / 2;
    return around(node.x, node.y, half, half);
  });

/** The box of each crowd block. */
export const blockBoxes = (crowds: readonly Crowd[], scale: number): Box[] =>
  crowds.flatMap((c) =>
    c.blocks.map((b) => ({
      left: c.x + screenToLocal(b.x, scale),
      right: c.x + screenToLocal(b.x + b.w, scale),
      top: c.y + screenToLocal(b.y, scale),
      bottom: c.y + screenToLocal(b.y + b.h, scale),
    })),
  );

/** A ship's chip in the map's coordinates. */
export function chipBox(arranged: Arranged<Ship>, picked: boolean, scale: number, side: ChipSide, drop = 0): Box {
  const { text, clear } = chipOf(arranged, picked, scale);
  const { x, y, width, height } = chipRect(text, clear, scale, picked, arranged.compact, side, drop);
  return around(arranged.pos.x + x, arranged.pos.y + y, width / 2, height / 2);
}

/**
 * The chips that leave their usual side, by ship: one whose usual place meets words or a crowd's block moves left,
 * right or under (and on down past the words there): a place on the canvas that meets no words, block or other ship,
 * and hides the least of any place's icon. With none free it stays (it is painted over the words). A chip on a crowd's ring has one place. Meant for the parked ships, once per layout.
 */
export function movedChips(
  ships: readonly Arranged<Ship>[],
  { scale, picked, span, labels, blocks, bodies }: {
    scale: number;
    picked: string | null;
    span: { left: number; right: number };
    labels: readonly Box[];
    blocks: readonly Box[];
    bodies: readonly Box[];
  },
): Map<string, ChipMove> {
  const moved = new Map<string, ChipMove>();
  const usual = (a: Arranged<Ship>) => {
    const { text, clear } = chipOf(a, a.ship.symbol === picked, scale);
    return chipSide(a.pos, clear, chipWidthPx(text), scale, span);
  };
  const boxOf = (a: Arranged<Ship>, side: ChipSide, drop = 0) => chipBox(a, a.ship.symbol === picked, scale, side, drop);
  for (const ship of ships) {
    if (ship.compact) continue;
    const first = usual(ship);
    const at = boxOf(ship, first);
    if (![...labels, ...blocks].some((b) => meets(at, b))) continue;
    // The other ships: their hulls and their chips.
    const others = ships
      .filter((o) => o !== ship)
      .flatMap((o) => {
        const { half } = drawnShip(o.ship, o.compact, o.ship.symbol === picked, scale);
        const at = moved.get(o.ship.symbol);
        return [around(o.pos.x, o.pos.y, half, half), boxOf(o, at?.side ?? usual(o), at?.drop)];
      });
    const taken = [...labels, ...blocks, ...others];
    // Under the ship the chip can also go on down, past the words it meets there.
    const below = () => {
      let drop = 0;
      for (const b of [...taken].sort((x, y) => x.top - y.top)) {
        const box = boxOf(ship, 0, drop);
        if (meets(box, b)) drop += b.bottom - box.top + screenToLocal(1, scale);
      }
      return drop;
    };
    // Of the free places the one that hides the least of any place's icon; a tie goes left, right, under.
    const [best] = ([-1, 1, 0] as const)
      .map((side) => ({ side, drop: side === 0 ? below() : 0 }))
      .map((move) => ({ move, box: boxOf(ship, move.side, move.drop) }))
      .filter(({ box }) => box.left >= span.left && box.right <= span.right && !taken.some((b) => meets(box, b)))
      .map(({ move, box }) => ({ move, hidden: bodies.reduce((sum, b) => sum + overlap(box, b), 0) }))
      .sort((x, y) => x.hidden - y.hidden);
    if (best) moved.set(ship.ship.symbol, best.move);
  }
  return moved;
}

/** The ships whose chip may be painted over the words: all but those on a crowd's block, which keeps its count in sight. */
export function raisedChips(ships: readonly Arranged<Ship>[], scale: number, picked: string | null, placeOf: (a: Arranged<Ship>) => ChipMove, blocks: readonly Box[]): Arranged<Ship>[] {
  return ships.filter((a) => {
    const { side, drop } = placeOf(a);
    return !blocks.some((b) => meets(chipBox(a, a.ship.symbol === picked, scale, side, drop), b));
  });
}
