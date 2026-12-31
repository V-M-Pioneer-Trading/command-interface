/**
 * Where a ship's name chip lies, and where the words of the places do: pure geometry in base units, shared by
 * `ShipLayer` (which draws the chip), `LabelLayer` (which draws the words) and `SystemCanvas` (which places the chips).
 */

import { iconLocalSize, screenToLocal } from "../../map/viewport";
import { CHIP_GAP_PX, CHIP_HEIGHT_PX, CROWD_PICKED_PX, CROWD_SPRITE_PX, chipWidthPx, drawsBig, numberOf, type Arranged, type Box, type Crowd } from "../../map/shipCrowds";
import { paintedExtent, shipDrawing, type Extent } from "../../map/sprites/ships";
import { waypointBaseSize } from "../../map/sprites/registry";
import { shortSymbol, systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import type { LayoutNode } from "../../map/systemLayout";
import type { Ship } from "../../api/agentService";

export const LABEL_FONT_PX = 10;
export const LABEL_GAP_PX = 4;
/** A construction line under the label sits this many font sizes below the one above. */
export const LABEL_LINE = 1.15;
// The label face is condensed: no letter of a label is wider than this on average, the outline included.
const LABEL_CHAR_PX = 5.5;

/** The four places a chip can take beside its ship, in the order they are tried. */
const SIDES = ["right", "left", "under", "above"] as const;
export type ChipSide = (typeof SIDES)[number];

/** A chip's centre, from its ship's. */
export interface ChipAt {
  x: number;
  y: number;
}

/**
 * Padding around an icon's edge that also responds to hover/click, in screen px. Capped per node by `clearance`, the
 * room it has before reaching another body's drawn icon: a flat inflation made small waypoints overhang their neighbours.
 */
const HIT_PAD_SCREEN = 5;

/** A place's hit circle. */
export function hitRadius(node: LayoutNode, scale: number): number {
  const half = iconLocalSize(waypointBaseSize(node.type), scale) / 2;
  return Math.max(half, Math.min(half + screenToLocal(HIT_PAD_SCREEN, scale), node.clearance));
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

const chipText = (ship: Ship, label: Arranged<Ship>["label"]) => (label === "full" ? ship.symbol : numberOf(ship.symbol));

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
  return { text: chipText(ship, label), clear };
}

export const chipSize = (text: string, scale: number) => ({ width: screenToLocal(chipWidthPx(text), scale), height: screenToLocal(CHIP_HEIGHT_PX, scale) });

/** The chip touching its ship on one side. */
export function chipAt(text: string, clear: Extent, scale: number, picked: boolean, onRing: boolean, side: ChipSide): ChipAt {
  const { width, height } = chipSize(text, scale);
  // The picked ship's ring reaches past its hull: a chip beside it keeps clear of the ring too.
  const gap = screenToLocal(picked && !onRing ? CHIP_GAP_PX * 2 : CHIP_GAP_PX, scale);
  if (side === "right") return { x: clear.right + gap + width / 2, y: 0 };
  if (side === "left") return { x: clear.left - gap - width / 2, y: 0 };
  return { x: 0, y: side === "under" ? clear.bottom + gap + height / 2 : clear.top - gap - height / 2 };
}

export const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const within = (a: Box, b: Box) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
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
export function chipBox({ ship, pos, label }: Arranged<Ship>, picked: boolean, scale: number, at: ChipAt): Box {
  const { width, height } = chipSize(chipText(ship, label), scale);
  return around(pos.x + at.x, pos.y + at.y, width / 2, height / 2);
}

/**
 * Where each ship's chip goes: always touching its ship, right, left, under or above it. The first of those that lies
 * wholly inside the canvas and covers no other chip or crowd's block, preferably covering no place's words; a chip
 * covers words rather than another chip. With no side wholly inside (a corner), it slides along its ship's edge until
 * it is. A chip on a crowd's ring is above its ship. A ship under way (`moving`) is placed by the canvas alone, and is
 * in no other chip's way: its passing moves no chip.
 */
export function placeChips(
  ships: readonly Arranged<Ship>[],
  { scale, picked, canvas, words, blocks, moving }: {
    scale: number;
    picked: string | null;
    /** What the canvas shows, in the map's coordinates. */
    canvas: Box;
    words: readonly Box[];
    blocks: readonly Box[];
    moving: ReadonlySet<string>;
  },
): Map<string, ChipAt> {
  const places = new Map<string, ChipAt>();
  const taken: Box[] = [...blocks];
  const put = (a: Arranged<Ship>, at: ChipAt) => {
    places.set(a.ship.symbol, at);
    if (!moving.has(a.ship.symbol)) taken.push(chipBox(a, a.ship.symbol === picked, scale, at));
  };
  // The ring's chips have one place each: they are there before any other chooses.
  for (const a of ships.filter((s) => s.compact)) {
    const { text, clear } = chipOf(a, a.ship.symbol === picked, scale);
    put(a, chipAt(text, clear, scale, a.ship.symbol === picked, true, "above"));
  }
  for (const a of ships.filter((s) => !s.compact)) {
    const isPicked = a.ship.symbol === picked;
    const { text, clear } = chipOf(a, isPicked, scale);
    const boxOf = (at: ChipAt) => chipBox(a, isPicked, scale, at);
    const sides = SIDES.map((side) => ({ side, at: chipAt(text, clear, scale, isPicked, false, side) }));
    const inside = sides.filter(({ at }) => within(boxOf(at), canvas));
    const under = moving.has(a.ship.symbol);
    const free = under ? inside : inside.filter(({ at }) => !taken.some((b) => meets(boxOf(at), b)));
    const clean = under ? free : free.filter(({ at }) => !words.some((b) => meets(boxOf(at), b)));
    const best = clean[0] ?? free[0] ?? inside[0];
    if (best) {
      put(a, best.at);
      continue;
    }
    // Along the edge only as far as the chip still touches the ship.
    const { width, height } = chipSize(text, scale);
    const slid = sides.map(({ side, at }) =>
      side === "right" || side === "left"
        ? { x: at.x, y: clamp(clamp(a.pos.y, canvas.top + height / 2, canvas.bottom - height / 2) - a.pos.y, clear.top - height / 2, clear.bottom + height / 2) }
        : { x: clamp(clamp(a.pos.x, canvas.left + width / 2, canvas.right - width / 2) - a.pos.x, clear.left - width / 2, clear.right + width / 2), y: at.y },
    );
    // A ship off the canvas has no place inside it: its chip stays at its right.
    put(a, slid.find((at) => within(boxOf(at), canvas)) ?? chipAt(text, clear, scale, isPicked, false, "right"));
  }
  return places;
}

/** The ships whose chip may be painted over the words: all but those on a crowd's block, which keeps its count in sight. */
export function raisedChips(ships: readonly Arranged<Ship>[], scale: number, picked: string | null, places: ReadonlyMap<string, ChipAt>, blocks: readonly Box[]): Arranged<Ship>[] {
  return ships.filter((a) => {
    const at = places.get(a.ship.symbol);
    return at !== undefined && !blocks.some((b) => meets(chipBox(a, a.ship.symbol === picked, scale, at), b));
  });
}
