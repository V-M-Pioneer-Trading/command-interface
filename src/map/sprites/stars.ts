/**
 * The system's star (meta#591): one sprite per system type of the game, and a neutral one for a type not read yet or
 * unknown. A star shines by itself, so it is shaded from its middle outwards, not lit from the upper left like a body.
 */

import { mulberry32 } from "../rand";
import { at, createPalette, makeAngularNoise, makeGrid, makeNoise, rampChar, setCell, type SpriteSource } from "./pixel";

/**
 * The game's `SystemType` enum (spacetraders-api-docs `models/SystemType.json`). The service's schema says only
 * `string`, so the list is written here; `Record<SystemType, …>` below makes a type without a look fail the typecheck.
 */
export const SYSTEM_TYPES = [
  "NEUTRON_STAR",
  "RED_STAR",
  "ORANGE_STAR",
  "BLUE_STAR",
  "YOUNG_STAR",
  "WHITE_DWARF",
  "BLACK_HOLE",
  "HYPERGIANT",
  "NEBULA",
  "UNSTABLE",
] as const;
export type SystemType = (typeof SYSTEM_TYPES)[number];

/** On-screen size in px at zoom 1, the mock's; grows like every body's. */
export const STAR_BASE_SIZE = 34;

export const NEUTRAL_STAR_ID = "star-UNKNOWN";

export function starSpriteId(type: string | null | undefined): string {
  return SYSTEM_TYPES.some((t) => t === type) ? `star-${String(type)}` : NEUTRAL_STAR_ID;
}

/** The type of `symbol` on the known-systems list; `undefined` while the list, or the system on it, is not read. */
export function systemTypeOf(
  systems: readonly { symbol: string; type?: string | null | undefined }[] | undefined,
  symbol: string,
): string | null | undefined {
  return systems?.find((s) => s.symbol === symbol)?.type;
}

const SIZE = 16;
const CENTRE = (SIZE - 1) / 2;
const EDGE = SIZE / 2;

interface Glow {
  /** Dark (rim) to light (middle). */
  ramp: readonly string[];
  halo: string;
  /** Radius of the solid disc, cells. */
  radius: number;
  /** How far the rim wobbles, as a share of the radius. */
  rough?: number;
  /** Length of the four straight rays past the disc, cells. */
  rays?: number;
}

/** A shining disc with a thinning halo: every plain star. */
function makeGlow(seed: number, { ramp, halo, radius, rough = 0, rays = 0 }: Glow): SpriteSource {
  const grid = makeGrid(SIZE);
  const pal = createPalette();
  const rand = mulberry32(seed);
  const rim = makeAngularNoise(rand, 9);
  const grain = makeNoise(rand, 6);
  for (let py = 0; py < SIZE; py += 1) {
    for (let px = 0; px < SIZE; px += 1) {
      const dx = px - CENTRE;
      const dy = py - CENTRE;
      const d = Math.hypot(dx, dy);
      const edge = radius * (1 + rough * (rim(Math.atan2(dy, dx)) - 0.5) * 2);
      if (d <= edge) {
        const t = 1.15 - (d / edge) * 0.8 + (grain(px / SIZE, py / SIZE) - 0.5) * 0.5;
        setCell(grid, px, py, rampChar(pal, ramp, t));
      } else if (d <= edge + 1.2) {
        setCell(grid, px, py, pal.key(halo, 0.55));
      } else if (d <= Math.min(EDGE, edge + 2.8) && (px + py) % 2 === 0) {
        setCell(grid, px, py, pal.key(halo, 0.3));
      }
      if (Math.min(Math.abs(dx), Math.abs(dy)) < 1 && d > edge && d <= radius + rays) setCell(grid, px, py, pal.key(halo, 0.8));
    }
  }
  return { size: SIZE, grid, palette: pal.palette };
}

/** A tiny hot core between two beams, tilted. */
function makeNeutron(): SpriteSource {
  const star = makeGlow(1, { ramp: ["#4aa8ff", "#a8e4ff", "#ffffff"], halo: "#4aa8ff", radius: 2.3 });
  const pal = createPalette();
  Object.assign(pal.palette, star.palette);
  const beam = "|";
  const tip = ":";
  pal.palette[beam] = "#bff0ff";
  pal.palette[tip] = ["#7788ff", 0.6];
  // The beams leave the core up-right and down-left.
  for (let i = 3; i <= 7; i += 1) {
    const char = i < 6 ? beam : tip;
    setCell(star.grid, 7 + i, 8 - i, char);
    setCell(star.grid, 8 - i, 7 + i, char);
  }
  return { size: SIZE, grid: star.grid, palette: pal.palette };
}

/** A black core, a thin photon ring and a flat accretion disc that passes in front of it. */
function makeBlackHole(): SpriteSource {
  const grid = makeGrid(SIZE);
  const pal = createPalette();
  const disc = ["#7a2408", "#b2440f", "#e0741c", "#ff9f33", "#ffd36b"];
  for (let py = 0; py < SIZE; py += 1) {
    for (let px = 0; px < SIZE; px += 1) {
      const dx = px - CENTRE;
      const dy = py - CENTRE;
      const d = Math.hypot(dx, dy);
      // The disc: a squashed ring, hotter on the side turning towards the viewer (left).
      const flat = Math.hypot(dx / 7.8, dy / 2.9);
      const onDisc = flat <= 1 && flat >= 0.55;
      if (onDisc && (dy > 0 || d > 4.6)) setCell(grid, px, py, rampChar(pal, disc, 0.6 - dx / 16 + (flat < 0.78 ? 0.25 : 0)));
      else if (d <= 3.6) setCell(grid, px, py, pal.key("#000000"));
      else if (d <= 4.6) setCell(grid, px, py, pal.key("#c9a6ff"));
      else if (d <= 5.6) setCell(grid, px, py, pal.key("#7d47c2", 0.45));
    }
  }
  return { size: SIZE, grid, palette: pal.palette };
}

/** A ragged two-coloured cloud over the whole tile, with a few young stars in it: not the small nebula of a waypoint. */
function makeSystemNebula(): SpriteSource {
  const grid = makeGrid(SIZE);
  const pal = createPalette();
  const rand = mulberry32(7);
  const rim = makeAngularNoise(rand, 8);
  const hue = makeNoise(rand, 3);
  const thick = makeNoise(rand, 5);
  for (let py = 0; py < SIZE; py += 1) {
    for (let px = 0; px < SIZE; px += 1) {
      const dx = px - CENTRE;
      const dy = py - CENTRE;
      // Wider than high, as a cloud.
      const d = Math.hypot(dx, dy * 1.3) / (EDGE * (0.65 + rim(Math.atan2(dy, dx)) * 0.55));
      if (d > 1 || (d > 0.75 && (px + py) % 2 === 0)) continue;
      const ramp = hue(px / SIZE, py / SIZE) > 0.5 ? ["#163a5c", "#1f6f8f", "#4fb8c4"] : ["#4a2163", "#8a3f8f", "#d25f9c"];
      const t = thick(px / SIZE, py / SIZE) * 1.4 - d * 0.5;
      const color = at(ramp, Math.max(0, Math.min(2, Math.floor(t * 3))));
      setCell(grid, px, py, pal.key(color, d > 0.55 ? 0.55 : 0.85));
    }
  }
  for (const [x, y] of [[5, 6], [9, 9], [11, 6]] as const) setCell(grid, x, y, pal.key("#ffffff"));
  return { size: SIZE, grid, palette: pal.palette };
}

const BUILD: Record<SystemType, () => SpriteSource> = {
  NEUTRON_STAR: makeNeutron,
  RED_STAR: () => makeGlow(2, { ramp: ["#6b1410", "#992216", "#c7361f", "#ee5a32", "#ff8a5c"], halo: "#c7361f", radius: 4.4 }),
  ORANGE_STAR: () => makeGlow(3, { ramp: ["#a8460c", "#d9660f", "#ff8c1a", "#ffb13d", "#ffe08a"], halo: "#ff8c1a", radius: 5, rays: 3 }),
  BLUE_STAR: () => makeGlow(4, { ramp: ["#1d4fc4", "#2f7df0", "#62acff", "#a9d6ff", "#eef8ff"], halo: "#3f8cff", radius: 5, rays: 3 }),
  // Still gathering itself: a ragged yellow disc.
  YOUNG_STAR: () => makeGlow(5, { ramp: ["#b8860b", "#e3b01c", "#ffd83d", "#ffee8a", "#fffbe0"], halo: "#ffd83d", radius: 4.2, rough: 0.4, rays: 2 }),
  WHITE_DWARF: () => makeGlow(6, { ramp: ["#9fc7d9", "#d4ecf5", "#ffffff"], halo: "#8fd8ff", radius: 2.6, rays: 4 }),
  BLACK_HOLE: makeBlackHole,
  // The largest: it fills the tile.
  HYPERGIANT: () => makeGlow(8, { ramp: ["#7a1f3d", "#b23a2a", "#e0651c", "#ffa033", "#ffd98a"], halo: "#e0651c", radius: 6.8, rough: 0.08 }),
  NEBULA: makeSystemNebula,
  // Broken and flaring: a jagged rim in magenta and sickly green.
  UNSTABLE: () => {
    const star = makeGlow(9, { ramp: ["#5c1466", "#9a1f8f", "#e0409f", "#b8ff5c", "#f4ffd0"], halo: "#b8ff5c", radius: 4.6, rough: 0.55 });
    // A crack across the disc.
    for (const [x, y] of [[5, 4], [6, 5], [6, 6], [7, 7], [8, 8], [8, 9], [9, 10], [10, 11]] as const) {
      at(star.grid, y)[x] = ".";
    }
    return star;
  },
};

/** id → sprite source, for the registry. */
export const STAR_SOURCES: readonly (readonly [string, () => SpriteSource])[] = [
  ...SYSTEM_TYPES.map((type) => [starSpriteId(type), BUILD[type]] as const),
  [NEUTRAL_STAR_ID, () => makeGlow(10, { ramp: ["#8a8a99", "#b4b4c2", "#d8d8e4", "#f5f6fa"], halo: "#b4b4c2", radius: 4.6, rays: 3 })],
];
