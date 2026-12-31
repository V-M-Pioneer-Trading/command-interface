import { describe, expect, it } from "vitest";
import art from "./shipArt.json";
import { partSpriteId } from "./parts";
import { getSprite } from "./registry";
import type { Sprite } from "./pixel";

/** CRC-32 of each glyph's rows of `docs/design/command-interface-redesign/art/ship-art.json` (meta), joined by "|". */
const PINNED: Record<string, number> = {
  m_cargo: 0xae8cc166,
  m_crew: 0x0340489d,
  m_envoy: 0xb9e091a4,
  m_passenger: 0x484ea613,
  m_mineral: 0x4d7cef36,
  m_gas: 0xbb6ba9d7,
  m_micro: 0x171fd103,
  m_ore: 0x8ae3385e,
  m_fuel: 0x475b22d5,
  m_lab: 0x62f81c6f,
  m_jump: 0x06c87ed1,
  m_warp: 0x098b1648,
  m_shield: 0xf9e792ac,
  t_siphon: 0x4f4fea0e,
  t_surveyor: 0xf2d89c44,
  t_sensor: 0x6ac3727a,
  t_mining: 0x50580d9d,
  t_laser: 0xe0420c2a,
  t_missile: 0x4d6bcfa9,
  t_turret: 0x8fd4682c,
  e_impulse: 0xa43943b2,
  e_ion: 0x68f934f8,
  e_hyper: 0x2864441d,
  r_solar: 0xadc96e5d,
  r_fusion: 0x034797c7,
  r_fission: 0xf106fd95,
  r_chemical: 0x16a17101,
  r_antimatter: 0x47d8b3bf,
};

/** A game symbol of every kind, and the glyph it draws. */
const SYMBOLS: [string, string][] = [
  ["MODULE_MINERAL_PROCESSOR_I", "m_mineral"],
  ["MODULE_GAS_PROCESSOR_I", "m_gas"],
  ["MODULE_CARGO_HOLD_I", "m_cargo"],
  ["MODULE_CREW_QUARTERS_I", "m_crew"],
  ["MODULE_ENVOY_QUARTERS_I", "m_envoy"],
  ["MODULE_PASSENGER_CABIN_I", "m_passenger"],
  ["MODULE_MICRO_REFINERY_I", "m_micro"],
  ["MODULE_ORE_REFINERY_I", "m_ore"],
  ["MODULE_FUEL_REFINERY_I", "m_fuel"],
  ["MODULE_SCIENCE_LAB_I", "m_lab"],
  ["MODULE_JUMP_DRIVE_I", "m_jump"],
  ["MODULE_WARP_DRIVE_I", "m_warp"],
  ["MODULE_SHIELD_GENERATOR_I", "m_shield"],
  ["MOUNT_GAS_SIPHON_I", "t_siphon"],
  ["MOUNT_SURVEYOR_I", "t_surveyor"],
  ["MOUNT_SENSOR_ARRAY_I", "t_sensor"],
  ["MOUNT_MINING_LASER_I", "t_mining"],
  ["MOUNT_LASER_CANNON_I", "t_laser"],
  ["MOUNT_MISSILE_LAUNCHER_I", "t_missile"],
  ["MOUNT_TURRET_I", "t_turret"],
  ["ENGINE_IMPULSE_DRIVE_I", "e_impulse"],
  ["ENGINE_ION_DRIVE_I", "e_ion"],
  ["ENGINE_HYPER_DRIVE_I", "e_hyper"],
  ["REACTOR_SOLAR_I", "r_solar"],
  ["REACTOR_FUSION_I", "r_fusion"],
  ["REACTOR_FISSION_I", "r_fission"],
  ["REACTOR_CHEMICAL_I", "r_chemical"],
  ["REACTOR_ANTIMATTER_I", "r_antimatter"],
];

function crc32(text: string): number {
  let crc = 0xffffffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const sprite = (symbol: string): Sprite => {
  const s = getSprite(partSpriteId(symbol) ?? "");
  if (!s) throw new Error(`no sprite for ${symbol}`);
  return s;
};

/** The sprite painted back onto rows of fills. */
function paint({ size, rects }: Sprite): (string | null)[][] {
  const grid = Array.from({ length: size }, () => new Array<string | null>(size).fill(null));
  for (const r of rects) {
    for (let y = r.y; y < r.y + r.h; y += 1) {
      const row = grid[y];
      if (row) for (let x = r.x; x < r.x + r.w; x += 1) row[x] = r.fill;
    }
  }
  return grid;
}

describe("part glyphs", () => {
  it("has the grids of ship-art.json", () => {
    const glyphs: Record<string, string[]> = art.parts.glyphs;
    expect(Object.fromEntries(Object.entries(glyphs).map(([k, rows]) => [k, crc32(rows.join("|"))]))).toEqual(PINNED);
  });

  it("finds every kind of the table from its game symbol", () => {
    expect(SYMBOLS.map(([, kind]) => kind).sort()).toEqual(Object.keys(PINNED).sort());
    for (const [symbol, kind] of SYMBOLS) expect(partSpriteId(symbol)).toBe(`part-${kind}-1`);
  });

  it("paints the glyph in the kind's colour and the highlight, centred in a 9 x 9 square", () => {
    const rows: string[] = art.parts.glyphs.m_cargo;
    const painted = paint(sprite("MODULE_CARGO_HOLD_I"));
    expect(painted).toHaveLength(9);
    expect(painted.slice(0, 7).map((row) => row.slice(1, 8))).toEqual(
      rows.map((row) => row.split("").map((c) => (c === "x" ? "#ffbb88" : c === "o" ? "#fff2b0" : null))),
    );
  });

  it.each([
    ["MOUNT_TURRET_I", "#7788ff"],
    ["ENGINE_ION_DRIVE_I", "#ff9900"],
    ["REACTOR_SOLAR_I", "#cc88ff"],
  ])("draws %s in its kind's colour", (symbol, colour) => {
    expect(sprite(symbol).rects.map((r) => r.fill)).toContain(colour);
  });

  it.each([
    ["MOUNT_MINING_LASER_I", [4]],
    ["MOUNT_MINING_LASER_II", [3, 5]],
    ["MOUNT_MINING_LASER_III", [2, 4, 6]],
    ["MODULE_CREW_QUARTERS", []],
  ])("shows the tier of %s as pips under the glyph", (symbol, columns) => {
    const painted = paint(sprite(symbol));
    expect(painted[7]?.every((fill) => fill === null)).toBe(true);
    expect(painted[8]?.flatMap((fill, x) => (fill === null ? [] : [x]))).toEqual(columns);
  });

  it("has no glyph for a symbol the table does not know", () => {
    expect(partSpriteId("MODULE_FROM_THE_FUTURE_I")).toBeNull();
    expect(partSpriteId(undefined)).toBeNull();
  });
});
