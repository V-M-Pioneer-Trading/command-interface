import { iconScreenSize } from "./viewport";
import type { LayoutNode, PlaceableShip, ShipPosition } from "./systemLayout";

/** More ships than this docked or in orbit at one waypoint make it a crowd (the redesign spec, "Ships at fleet scale"). */
export const CROWDED_OVER = 3;

/** From this zoom up the body "fills about a third of the map" and a crowd's ships spread on rings round it. */
export const NEAR_SCALE = 6;

// Chip metrics, in screen px: one source for the ship chips (`ShipLayer`) and the boxes this module keeps apart.
export const CHIP_FONT_PX = 10;
export const CHIP_GAP_PX = 4;
// A chip is sized from its text's length (the font is not measurable in an SVG without a DOM round trip).
export const CHIP_CHAR_PX = 6;
export const CHIP_PAD_PX = 5;
export const CHIP_HEIGHT_PX = CHIP_FONT_PX + 6;

/** The sprite of a ship on a ring, in px: ships in a crowd are drawn at one small size whatever their frame. */
export const CROWD_SPRITE_PX = 12;
/** The picked ship on a ring, in px: the big view at one size that reads, without burying the ring round it. */
export const CROWD_PICKED_PX = 48;

const BODY_GAP_PX = 6;
/** The gap between two blocks of one row, screen px. */
export const BLOCK_GAP_PX = 4;
const RING_STEP_PX = 34;
const ARC_PX = 8;
const DEFAULT_BODY_RADIUS = 8;

/** The part of a ship's symbol after the last `-`: the chip text of a ship on a ring. */
export function numberOf(symbol: string): string {
  return symbol.slice(symbol.lastIndexOf("-") + 1);
}

/** The width of a chip carrying `text`, in screen px. */
export const chipWidthPx = (text: string): number => text.length * CHIP_CHAR_PX + CHIP_PAD_PX * 2;

/** The width of a block carrying a count: a chip with room for its digits and the rounded ends, screen px. */
export const blockWidthPx = (count: number): number => chipWidthPx("0") + (String(count).length - 1) * CHIP_CHAR_PX + CHIP_HEIGHT_PX;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The half size in px of the picked ship of a far crowd when the caller does not say: the biggest big view at 6x. */
export const FAR_SPRITE_HALF_PX = 64;

/** Whether a ship is drawn as the big top view: the picked one, and a ship named in full once the map is zoomed in. */
export const drawsBig = (compact: boolean, picked: boolean, scale: number): boolean => picked || (!compact && scale >= NEAR_SCALE);

/** What a ship takes up round its own centre, in screen px: the chip above the sprite (`spriteHalf` px, the small ring sprite by default). */
export function crowdBox(chipText: string, spriteHalf = CROWD_SPRITE_PX / 2): Box {
  const half = Math.max(chipWidthPx(chipText), spriteHalf * 2) / 2;
  return { left: -half, right: half, top: -(spriteHalf + CHIP_GAP_PX + CHIP_HEIGHT_PX), bottom: spriteHalf };
}

export interface Arranged<S> {
  ship: S;
  pos: ShipPosition;
  /** The chip text: the whole symbol, or only its number (a ship on a ring). */
  label: "full" | "number";
  /** On a ring: drawn at the one small size (`CROWD_SPRITE_PX`). */
  compact: boolean;
}

/** One kind of work at a crowd: a small block with its count. `x`, `y`, `w`, `h` are screen px, `x`/`y` the top-left corner relative to the body's centre. */
export interface CrowdBlock {
  kind: string;
  count: number;
  /** Every symbol of the block, in number order. */
  ships: string[];
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A place with more than `CROWDED_OVER` ships docked or in orbit. `x`, `y`: the body, base units. */
export interface Crowd {
  waypoint: string;
  x: number;
  y: number;
  /** Every ship docked or in orbit there, the picked one included (what the Fleet link lists). */
  total: number;
  /** One per kind, far and near (near: above the outermost ring). The picked ship is in no block. */
  blocks: CrowdBlock[];
  /** The top of everything the crowd draws, screen px relative to the body centre (the blocks' top edge, as `CrowdBlock.y`). */
  top: number;
  /** The bottom of everything the crowd draws, same frame: far, the picked ship's box (else the body); near, the body and every ring ship's box. */
  bottom: number;
}

/** The gap between the crowd list and the edge of what the crowd draws, in screen px. */
const LIST_GAP_PX = BODY_GAP_PX;

/**
 * Where the list a crowd opens is anchored, screen px in the canvas: centred on the body, a gap past the crowd's drawn
 * extent (`top`, `bottom`) on the side with more free canvas height (a tie goes below). `above`: `y` is the list's
 * bottom edge, else its top edge.
 */
export function crowdListAnchor(
  crowd: Crowd,
  view: { scale: number; tx: number; ty: number },
  canvasHeight: number,
): { x: number; y: number; above: boolean } {
  const bodyY = crowd.y * view.scale + view.ty;
  const topY = bodyY + crowd.top;
  const bottomY = bodyY + crowd.bottom;
  const above = topY > canvasHeight - bottomY;
  return { x: crowd.x * view.scale + view.tx, y: above ? topY - LIST_GAP_PX : bottomY + LIST_GAP_PX, above };
}

export interface ArrangeOptions {
  /** The map's zoom: crowds are laid out in screen px, so their size does not change with it. */
  scale: number;
  /** A body's drawn radius at zoom 1, base units (as for `placeShips`). */
  bodyRadius?: (node: LayoutNode) => number;
  /** A ship's kind of work, an opaque string. Without it every ship is one kind. */
  kindOf?: (symbol: string) => string;
  /** Whether the operator flies this ship by hand: such a ship is never folded into a crowd (no block, no ring) and is named in full at any zoom. */
  manual?: (symbol: string) => boolean;
  picked: string | null;
  /** Half the picked ship's drawn hull, screen px: its room under a far crowd and over a ring. */
  pickedHalfPx?: number;
}

/** Symbols sort by number, so SHIP-2 comes before SHIP-10. */
const byNumber = new Intl.Collator("en", { numeric: true }).compare;
/** Where a ship is parked (docked or in orbit); `undefined` under way or without a place. The Fleet filter and a crowd's `total` share this rule. */
export function parkedWaypoint(ship: PlaceableShip): string | undefined {
  const at = ship.nav?.status === "IN_TRANSIT" ? undefined : ship.nav?.waypointSymbol;
  return at === "" ? undefined : at;
}

const intersects = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Whether the box comes closer to the origin than `radius`. */
function touchesDisc(box: Box, radius: number): boolean {
  const dx = box.left > 0 ? box.left : box.right < 0 ? -box.right : 0;
  const dy = box.top > 0 ? box.top : box.bottom < 0 ? -box.bottom : 0;
  return Math.hypot(dx, dy) < radius;
}

/**
 * What to draw for the ships `placeShips` placed. A place with `CROWDED_OVER` ships or fewer docked or in orbit, a
 * ship under way and a ship alone pass through as placed, named in full. A crowded place (the picked ship counts)
 * shows, far: no sprites but one block per kind of work with its count (`crowds`), near (`NEAR_SCALE` and up): its
 * ships on rings round the body, one ring per kind, a number chip each, and the same blocks above the outermost ring (so
 * the list opens at any zoom). The picked ship is always drawn, named in full (near, in the spot it has unpicked).
 *
 * Positions depend only on the set of ships, never on their order.
 */
export function arrangeShips<S extends PlaceableShip>(
  placed: readonly { ship: S; pos: ShipPosition }[],
  index: ReadonlyMap<string, LayoutNode>,
  { scale, bodyRadius, kindOf, manual, picked, pickedHalfPx = FAR_SPRITE_HALF_PX }: ArrangeOptions,
): { ships: Arranged<S>[]; crowds: Crowd[] } {
  // A manual ship is no member of any crowd: it does not count toward `CROWDED_OVER` and is drawn in no block and on no ring.
  const isManual = (symbol: string) => manual?.(symbol) ?? false;
  const parkedAt = new Map<string, { ship: S; pos: ShipPosition }[]>();
  const parkedManual = new Map<string, number>();
  for (const entry of placed) {
    const at = parkedWaypoint(entry.ship);
    if (at === undefined) continue;
    if (isManual(entry.ship.symbol)) parkedManual.set(at, (parkedManual.get(at) ?? 0) + 1);
    else parkedAt.set(at, [...(parkedAt.get(at) ?? []), entry]);
  }
  const crowded = new Map([...parkedAt].filter(([at, list]) => list.length > CROWDED_OVER && index.has(at)));

  const ships: Arranged<S>[] = [];
  for (const { ship, pos } of placed) {
    const at = parkedWaypoint(ship);
    if (at === undefined || !crowded.has(at) || isManual(ship.symbol)) ships.push({ ship, pos, label: "full", compact: false });
  }

  const crowds: Crowd[] = [];
  const near = scale >= NEAR_SCALE;
  for (const [waypoint, list] of [...crowded].sort(([a], [b]) => byNumber(a, b))) {
    const node = index.get(waypoint);
    if (!node) continue;
    const radiusPx = iconScreenSize((bodyRadius ? bodyRadius(node) : DEFAULT_BODY_RADIUS) * 2, scale) / 2;
    const members = [...list].sort((a, b) => byNumber(a.ship.symbol, b.ship.symbol));
    const kindFor = (symbol: string) => kindOf?.(symbol) ?? "ship";
    const crowd: Crowd = { waypoint, x: node.x, y: node.y, total: members.length + (parkedManual.get(waypoint) ?? 0), blocks: [], top: 0, bottom: radiusPx };
    crowds.push(crowd);

    // Biggest kind first (ties by name), so the order does not depend on the input's.
    const byKind = (list: typeof members) => {
      const kinds = new Map<string, typeof members>();
      for (const m of list) kinds.set(kindFor(m.ship.symbol), [...(kinds.get(kindFor(m.ship.symbol)) ?? []), m]);
      return [...kinds].sort(([ka, a], [kb, b]) => b.length - a.length || byNumber(ka, kb));
    };
    // The blocks count every ship but the picked one, which is drawn in full.
    const blockKinds = byKind(members.filter((m) => m.ship.symbol !== picked));
    /** One block per kind in a row centred over the body, its top edge at `top` px. */
    const placeBlocks = (top: number) => {
      crowd.top = top;
      const widths = blockKinds.map(([, m]) => blockWidthPx(m.length));
      const row = widths.reduce((sum, w) => sum + w, 0) + BLOCK_GAP_PX * Math.max(0, blockKinds.length - 1);
      let x = -row / 2;
      blockKinds.forEach(([kind, m], i) => {
        const w = widths[i] ?? 0;
        crowd.blocks.push({ kind, count: m.length, ships: m.map((e) => e.ship.symbol), x, y: top, w, h: CHIP_HEIGHT_PX });
        x += w + BLOCK_GAP_PX;
      });
    };

    if (!near) {
      // The picked ship, kept at its own size and full name, sits under the body: the blocks are above it, so the two never meet.
      const pickedEntry = members.find((m) => m.ship.symbol === picked);
      if (pickedEntry) {
        const y = radiusPx + BODY_GAP_PX + CHIP_HEIGHT_PX + CHIP_GAP_PX + pickedHalfPx;
        crowd.bottom = y + pickedHalfPx;
        ships.push({ ship: pickedEntry.ship, pos: { x: node.x, y: node.y + y / scale, angle: 0 }, label: "full", compact: false });
      }
      placeBlocks(-(radiusPx + BODY_GAP_PX + CHIP_HEIGHT_PX));
      continue;
    }

    // Near: each kind on its own ring, first fit round the ring, a spot taken only if its box overlaps no other and
    // leaves the body clear. Every ship is laid out with its number chip, the picked one too, so a pick moves nothing;
    // its full name is wider and paints on top (last in `ships`).
    const todo = byKind(members).flatMap(([, m]) => m);

    const taken: Box[] = [];
    const cursor = new Map<number, number>();
    let ring = 0;
    let maxRing = 0;
    let lastKind: string | null = null;
    for (const entry of todo) {
      const kind = kindFor(entry.ship.symbol);
      if (lastKind !== null && kind !== lastKind) ring = maxRing + 1;
      lastKind = kind;
      const box = crowdBox(numberOf(entry.ship.symbol));
      let r = ring;
      for (;;) {
        const radius = radiusPx + CHIP_HEIGHT_PX + CHIP_GAP_PX + r * RING_STEP_PX;
        const slots = Math.max(1, Math.floor((2 * Math.PI * radius) / ARC_PX));
        let j = cursor.get(r) ?? 0;
        let placedAt: { x: number; y: number } | null = null;
        while (j < slots && !placedAt) {
          const angle = -Math.PI / 2 + ((j + (r % 2) * 0.5) * 2 * Math.PI) / slots;
          const x = Math.cos(angle) * radius;
          const y = Math.sin(angle) * radius;
          const at = { left: x + box.left, right: x + box.right, top: y + box.top, bottom: y + box.bottom };
          if (!touchesDisc(at, radiusPx + 2) && !taken.some((t) => intersects(t, at))) {
            taken.push(at);
            placedAt = { x, y };
          }
          j += 1;
        }
        cursor.set(r, j);
        if (placedAt) {
          ships.push({
            ship: entry.ship,
            pos: { x: node.x + placedAt.x / scale, y: node.y + placedAt.y / scale, angle: 0 },
            label: entry.ship.symbol === picked ? "full" : "number",
            compact: true,
          });
          ring = r;
          maxRing = Math.max(maxRing, r);
          break;
        }
        r += 1;
      }
    }
    // The blocks stay at any zoom, so the list opens at any zoom: above everything the rings and the picked ship's
    // full name take up, on the same side as the far blocks.
    const pickedAt = ships.find((a) => a.ship.symbol === picked && a.compact);
    const pickedTop = pickedAt ? (pickedAt.pos.y - node.y) * scale + crowdBox(pickedAt.ship.symbol, pickedHalfPx).top : 0;
    crowd.bottom = Math.max(radiusPx, ...taken.map((t) => t.bottom));
    placeBlocks(Math.min(0, pickedTop, ...taken.map((t) => t.top)) - BLOCK_GAP_PX - CHIP_HEIGHT_PX);
  }
  // The picked ship last, so it paints over a neighbour its longer name reaches. Its chip takes no pointer events (`ShipLayer`), so a neighbour under it stays pickable.
  return { ships: [...ships.filter((a) => a.ship.symbol !== picked), ...ships.filter((a) => a.ship.symbol === picked)], crowds };
}
