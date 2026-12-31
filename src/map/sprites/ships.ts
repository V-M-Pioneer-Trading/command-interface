/**
 * Ship and badge sprites. A ship's grid is data: `shipArt.json`, the runtime copy of meta's
 * `docs/design/command-interface-redesign/art/ship-art.json` (frames, livery, and the part glyphs for the Parts and
 * Shipyard tools). A sprite's id says everything about it (frame, livery, and for the big view what is fitted), so it is
 * built once, on first use, and cached: no redraw per animation frame.
 */

import art from "./shipArt.json";
import { compileSprite, createPalette, makeGrid, setCell, spriteFromRows, lookup, type Grid, type Sprite } from "./pixel";

const FRAME_ROWS: Record<string, string[]> = art.frames.rows;
const FIXED: Record<string, string> = art.frames.fixed;
const PART_KEYS = Object.entries(art.parts.symbolContains);

/** A frame the data does not know: a plain hull. */
const UNKNOWN_ROWS = [
  "....0....",
  "...030...",
  "..04320..",
  ".04d3220.",
  ".0443220.",
  ".044a220.",
  ".0443220.",
  ".0443220.",
  "..00000..",
  "...e.e...",
];
const UNKNOWN = "UNKNOWN";

/** A frame symbol → the key of its rows in the art, `UNKNOWN` for any other. */
function frameKey(frameSymbol: string | undefined): string {
  const key = frameSymbol?.replace(/^FRAME_/, "") ?? UNKNOWN;
  return Object.hasOwn(FRAME_ROWS, key) ? key : UNKNOWN;
}

const rowsOf = (key: string): string[] => FRAME_ROWS[key] ?? UNKNOWN_ROWS;

/** The longer side of a frame's grid, in cells. */
function cellsOf(key: string): number {
  const rows = rowsOf(key);
  return Math.max(rows.length, rows[0]?.length ?? 0);
}

function crc32(text: string): number {
  let crc = 0xffffffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** The rule of `shipArt.json`: a ship looks the same on every screen. */
export function liveryOf(shipSymbol: string): { ramp: number; accent: number } {
  const hash = crc32(shipSymbol);
  return { ramp: hash % art.livery.hullRamps.length, accent: (hash >>> 3) % art.livery.accents.length };
}

/** The id of the sprite of a ship, or, without a symbol (a type in a yard), of the frame in the one neutral livery. */
export function shipSpriteId(frameSymbol: string | undefined, shipSymbol?: string): string {
  if (shipSymbol === undefined) return `ship-${frameKey(frameSymbol)}-neutral`;
  const { ramp, accent } = liveryOf(shipSymbol);
  return `ship-${frameKey(frameSymbol)}-${String(ramp)}-${String(accent)}`;
}

/** What is fitted to a ship, as the reads give it. */
export interface Fitted {
  mounts?: readonly { symbol: string }[] | null | undefined;
  modules?: readonly { symbol: string }[] | null | undefined;
}

const ROMAN = /_(I{1,3})$/;
/** Cargo pods shown at most, however many tiers of hold are fitted. */
const MAX_PODS = 4;

/** The marks of a fit, one word per kind of part with its tier (cargo holds add up), in a fixed order. */
function fitKey({ mounts, modules }: Fitted): string {
  const tiers = new Map<string, number>();
  for (const { symbol } of [...(mounts ?? []), ...(modules ?? [])]) {
    const kind = PART_KEYS.find(([part]) => symbol.includes(part))?.[1];
    if (kind === undefined) continue;
    const tier = ROMAN.exec(symbol)?.[1]?.length ?? 1;
    const had = tiers.get(kind) ?? 0;
    tiers.set(kind, kind === "m_cargo" ? Math.min(MAX_PODS, had + tier) : Math.max(had, tier));
  }
  return [...tiers]
    .map(([kind, tier]) => `${kind}${String(tier)}`)
    .sort()
    .join(".");
}

/** The id of the big top view: the ship's frame and livery with what is fitted on the hull. */
export function bigShipSpriteId(frameSymbol: string | undefined, shipSymbol: string, fitted: Fitted): string {
  return `${shipSpriteId(frameSymbol, shipSymbol)}-big-${fitKey(fitted)}`;
}

/** A frame's longer side on the map at zoom 1, px: the base plus one px per cell, so a carrier outmasses a probe. */
const HULL_BASE_PX = 14;
/** The big view's hull is drawn this many times the small one. */
const BIG_HULL = 2;
/** Cells of the big view per cell of the small one, and the room around the hull for the marks. */
const BIG_CELLS = 3;
const BIG_PAD = 16;

/**
 * How a ship is drawn on the map at zoom 1: the sprite, the length of its hull in px (rings and the chip go by it)
 * and the size of the whole square, which in the big view holds the marks around the hull too.
 */
export function shipDrawing(
  ship: Fitted & { symbol: string; frame: { symbol: string } },
  big: boolean,
): { id: string; hullPx: number; drawPx: number } {
  const cells = cellsOf(frameKey(ship.frame.symbol));
  const hullPx = (HULL_BASE_PX + cells) * (big ? BIG_HULL : 1);
  if (!big) return { id: shipSpriteId(ship.frame.symbol, ship.symbol), hullPx, drawPx: hullPx };
  const id = bigShipSpriteId(ship.frame.symbol, ship.symbol, ship);
  return { id, hullPx, drawPx: (hullPx * (cells * BIG_CELLS + BIG_PAD * 2)) / (cells * BIG_CELLS) };
}

interface Colours {
  ramp: readonly string[];
  accent: string;
}

/** The colours an id's livery words name: `neutral`, or a ramp and an accent. */
function coloursOf([ramp, accent]: readonly string[]): Colours {
  const hull = art.livery.hullRamps[ramp === "neutral" ? 0 : Number(ramp)] ?? [];
  // Neutral: the accent is one of the hull's own tones.
  return { ramp: hull, accent: (ramp === "neutral" ? hull[3] : art.livery.accents[Number(accent)]) ?? "" };
}

/** The colour a character of a frame grid stands for; `undefined` for an empty cell. */
function colourOf(char: string, { ramp, accent }: Colours): string | undefined {
  if (char === ".") return undefined;
  if (char === "a") return accent;
  return FIXED[char] ?? ramp[Number(char)];
}

/** The frame's grid in a square, `scale` cells a cell, `pad` cells of room on each side. */
function hullGrid(key: string, colours: Colours, scale: number, pad: number) {
  const rows = rowsOf(key);
  const side = cellsOf(key) * scale + pad * 2;
  const grid: Grid = makeGrid(side);
  const palette = createPalette();
  const height = rows.length * scale;
  const width = (rows[0]?.length ?? 0) * scale;
  const left = Math.floor((side - width) / 2);
  const top = Math.floor((side - height) / 2);
  /** A cell of the square. A write outside it is dropped, so no write lands off the grid. */
  const put = (x: number, y: number, colour: string, opacity = 1) => {
    const [cx, cy] = [Math.round(x), Math.round(y)];
    if (cx >= 0 && cy >= 0 && cx < side && cy < side) setCell(grid, cx, cy, palette.key(colour, opacity));
  };
  rows.forEach((row, r) => {
    row.split("").forEach((char, c) => {
      const colour = colourOf(char, colours);
      if (colour === undefined) return;
      for (let y = 0; y < scale; y += 1) for (let x = 0; x < scale; x += 1) put(left + c * scale + x, top + r * scale + y, colour);
    });
  });
  return { grid, palette, side, put, left, top, width, height };
}

/**
 * The marks of the fitted parts on the big hull, after the rules of the art's reference generator (`ships.py` in meta).
 * `x` counts from the middle of the hull, `r` from its nose; `L` is the hull's length, `W` its half width.
 */
function drawMarks(hull: ReturnType<typeof hullGrid>, fit: string, colours: Colours): void {
  const tiers = new Map(fit === "" ? [] : fit.split(".").map((word) => [word.slice(0, -1), Number(word.slice(-1))] as const));
  const { grid, put, left, top, width, height: L } = hull;
  const mid = left + Math.floor(width / 2);
  const W = Math.floor(width / 2);
  const dot = (x: number, r: number, colour: string, opacity?: number) => { put(mid + x, top + r, colour, opacity); };
  // Each row's own half width, read before any mark is drawn.
  const halves = grid.slice(top, top + L).map((row) => {
    const first = row.findIndex((cell) => cell !== ".");
    return first < 0 ? 0 : mid - first;
  });
  const halfAt = (r: number) => halves[Math.max(0, Math.min(L - 1, r))] ?? W;
  const ring = (cx: number, cy: number, rx: number, ry: number, colour: string, from = 0, to = 360) => {
    for (let a = from; a < to; a += 6) dot(cx + rx * Math.cos((a * Math.PI) / 180), cy + ry * Math.sin((a * Math.PI) / 180), colour);
  };
  /** `rows` cells down both sides from row `r`, `inset` of the way out to the hull's edge. */
  const sides = (r: number, rows: number, colour: (sx: number) => string, inset: number) => {
    for (const sx of [-1, 1]) for (let i = 0; i < rows; i += 1) dot(sx * Math.max(1, Math.round(halfAt(r + i) * inset)), r + i, colour(sx));
  };
  const at = (share: number) => Math.round(L * share);
  const has = (...kinds: string[]) => kinds.some((kind) => tiers.has(kind));

  const mining = tiers.get("t_mining");
  if (mining !== undefined) {
    const n = (mining + 1) * 3;
    for (let r = -n; r < 0; r += 1) dot(0, r, colours.ramp[3] ?? "");
    dot(0, -n, "#ffcc33");
    dot(0, -n - 1, "#fff2b0");
  }
  if (has("t_siphon")) {
    for (const sx of [-1, 1]) for (let i = 0; i < 6; i += 1) dot(sx * (Math.round(W / 2) + i), -1 - Math.floor(i / 2), "#57e0d8");
  }
  if (has("t_surveyor")) {
    ring(-(W + 4), at(0.28), 4, 4, "#a9b4ff");
    dot(-(W + 4), at(0.28), "#f5f6fa");
  }
  if (has("t_sensor")) {
    for (let i = 0; i < 9; i += 1) dot(W + 1 + i, at(0.5) - i, "#cc88ff");
    dot(W + 10, at(0.5) - 9, "#f5f6fa");
  }
  if (has("t_turret", "t_laser", "t_missile")) {
    for (const sx of [-1, 1]) {
      for (let r = at(0.45) - 6; r < at(0.45); r += 1) dot(sx * W, r, colours.ramp[3] ?? "");
      dot(sx * W, at(0.45) - 7, "#dd4444");
    }
  }
  for (let pod = 0; pod < (tiers.get("m_cargo") ?? 0); pod += 1) {
    const r0 = at(0.42) + pod * 8;
    for (const sx of [-1, 1]) {
      for (let r = r0; r < r0 + 6; r += 1) {
        const w = halfAt(r);
        for (let x = w + 1; x <= w + 5; x += 1) dot(sx * x, r, (x + r) % 3 === 0 ? "#d6b473" : "#86672c");
      }
    }
  }
  if (has("m_mineral", "m_gas", "m_micro", "m_ore", "m_fuel")) {
    sides(at(0.3), 6, (sx) => (sx > 0 && has("m_gas") ? "#57e0d8" : "#ff9966"), 0.5);
  }
  if (has("m_crew", "m_passenger", "m_envoy")) {
    for (let r = at(0.62); r < at(0.8); r += 4) sides(r, 2, () => "#ffe9a8", 0.45);
  }
  if (has("m_lab")) ring(0, at(0.55), 3, 3, "#f5f6fa");
  if (has("m_jump", "m_warp")) {
    const colour = has("m_jump") ? "#cc88ff" : "#7788ff";
    ring(0, L - 6, W + 4, (W + 4) / 2, colour, 20, 160);
    ring(0, L - 6, W + 4, (W + 4) / 2, colour, 200, 340);
  }
  if (has("m_shield")) {
    const radius = Math.max(L * 0.62, W + 9);
    for (let a = 0; a < 360; a += 4) {
      const x = Math.round(radius * 0.8 * Math.cos((a * Math.PI) / 180));
      const r = Math.round(L / 2 + radius * Math.sin((a * Math.PI) / 180));
      if (grid[top + r]?.[mid + x] === ".") dot(x, r, "#7788ff", 0.55);
    }
  }
}

function buildShip(id: string): Sprite | null {
  const [prefix, key, ...rest] = id.split("-");
  if (prefix !== "ship" || key === undefined) return null;
  const big = rest.indexOf("big");
  if (big < 0) {
    const small = hullGrid(key, coloursOf(rest), 1, 0);
    return compileSprite(id, small.side, small.grid, small.palette.palette);
  }
  const colours = coloursOf(rest.slice(0, big));
  const hull = hullGrid(key, colours, BIG_CELLS, BIG_PAD);
  drawMarks(hull, rest[big + 1] ?? "", colours);
  return compileSprite(id, hull.side, hull.grid, hull.palette.palette);
}

const built = new Map<string, Sprite>();

/** The ship sprite an id names, built on first use; `null` for an id that is no ship's. */
export function shipSprite(id: string): Sprite | null {
  const known = built.get(id);
  if (known) return known;
  const sprite = buildShip(id);
  if (sprite) built.set(id, sprite);
  return sprite;
}

/** A box round a ship's centre, in the units of the size its square is drawn at. */
export interface Extent {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const corners = new Map<string, [number, number][]>();

/** The corners of a sprite's painted runs, from the middle of its square, as shares of its side. */
function cornersOf(id: string): [number, number][] {
  let points = corners.get(id);
  if (!points) {
    const sprite = shipSprite(id);
    points = (sprite?.rects ?? []).flatMap(({ x, y, w, h }) => {
      const side = sprite?.size ?? 1;
      const at = (cx: number, cy: number): [number, number] => [cx / side - 0.5, cy / side - 0.5];
      return [at(x, y), at(x + w, y), at(x, y + h), at(x + w, y + h)];
    });
    corners.set(id, points);
  }
  return points;
}

/** What a ship sprite paints, drawn `size` wide and turned `angle` degrees: the box round its centre and every run. */
export function paintedExtent(id: string, size: number, angle: number): Extent {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const box = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const [px, py] of cornersOf(id)) {
    const [x, y] = [(px * cos - py * sin) * size, (px * sin + py * cos) * size];
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y);
  }
  return box;
}

/**
 * The frame each ship type the game sells is built on, for a yard that lists types before it has priced them (an entry
 * with prices carries its own frame symbol). A type that is not here draws as an unknown frame.
 */
const TYPE_FRAME: Record<string, string> = {
  SHIP_PROBE: "FRAME_PROBE",
  SHIP_MINING_DRONE: "FRAME_DRONE",
  SHIP_SIPHON_DRONE: "FRAME_DRONE",
  SHIP_SURVEYOR: "FRAME_DRONE",
  SHIP_LIGHT_SHUTTLE: "FRAME_SHUTTLE",
  SHIP_LIGHT_HAULER: "FRAME_LIGHT_FREIGHTER",
  SHIP_HEAVY_FREIGHTER: "FRAME_HEAVY_FREIGHTER",
  SHIP_REFINING_FREIGHTER: "FRAME_HEAVY_FREIGHTER",
  SHIP_BULK_FREIGHTER: "FRAME_BULK_FREIGHTER",
  SHIP_INTERCEPTOR: "FRAME_INTERCEPTOR",
  SHIP_COMMAND_FRIGATE: "FRAME_FRIGATE",
  SHIP_EXPLORER: "FRAME_EXPLORER",
  SHIP_ORE_HOUND: "FRAME_MINER",
};

/** The frame symbol of a ship type, `undefined` for a type this file does not know. */
export function frameOfType(shipType: string): string | undefined {
  return TYPE_FRAME[shipType];
}

// ── Badges ────────────────────────────────────────────────────────────────
// 5x5 glyphs stamped at the corners of an icon. Only the roles this fleet
// actually flies get one; everything else renders bare.

function badge(id: string, rows: string[], color: string): Sprite {
  return spriteFromRows(id, rows, { x: color, o: "#05070c" });
}

const ROLE_GLYPHS: Record<string, string[]> = {
  EXCAVATOR: ["x...x", ".x.x.", "..x..", ".xxx.", "..x.."],
  HAULER: ["xxxxx", "x...x", "x...x", "x...x", "xxxxx"],
  SURVEYOR: ["..x..", ".x.x.", "x...x", ".x.x.", "..x.."],
  SATELLITE: ["..x..", ".xxx.", "xxxxx", "..x..", "..x.."],
  COMMAND: ["x.x.x", "xxxxx", ".xxx.", "..x..", "....."],
};

const TRAIT_GLYPHS: Record<string, string[]> = {
  MARKETPLACE: [".xxx.", "x...x", "x.x.x", "x...x", ".xxx."],
  SHIPYARD: ["xxxxx", "..x..", "..x..", ".x.x.", "x...x"],
  UNDER_CONSTRUCTION: ["x..x.", ".x..x", "x..x.", ".x..x", "x..x."],
};

export const ROLE_BADGE_COLOR: Record<string, string> = {
  EXCAVATOR: "#ffcc33",
  HAULER: "#33cc99",
  SURVEYOR: "#7788ff",
  SATELLITE: "#cc88ff",
  COMMAND: "#ff9900",
};

export const TRAIT_BADGE_COLOR: Record<string, string> = {
  MARKETPLACE: "#33cc99",
  SHIPYARD: "#cc88ff",
  UNDER_CONSTRUCTION: "#ffcc33",
};

export const BADGE_SPRITES: Sprite[] = [
  ...Object.entries(ROLE_GLYPHS).map(([role, rows]) =>
    badge(`role-${role}`, rows, lookup(ROLE_BADGE_COLOR, role)),
  ),
  ...Object.entries(TRAIT_GLYPHS).map(([trait, rows]) =>
    badge(`trait-${trait}`, rows, lookup(TRAIT_BADGE_COLOR, trait)),
  ),
];

export function roleBadgeId(role: string | undefined): string | null {
  return role !== undefined && ROLE_GLYPHS[role] ? `role-${role}` : null;
}

export function traitBadgeId(trait: string): string | null {
  return TRAIT_GLYPHS[trait] ? `trait-${trait}` : null;
}

// A 5x5 glyph can hint at a meaning but never state one — hovering a badge
// spells it out.
export const BADGE_LABEL: Record<string, string> = {
  "trait-MARKETPLACE": "Marketplace — buy & sell cargo",
  "trait-SHIPYARD": "Shipyard — purchase ships",
  "trait-UNDER_CONSTRUCTION": "Under construction",
  "role-EXCAVATOR": "Excavator — mines asteroids",
  "role-HAULER": "Hauler — moves cargo",
  "role-SURVEYOR": "Surveyor — scans for deposits",
  "role-SATELLITE": "Satellite — stationary probe",
  "role-COMMAND": "Command ship",
};
