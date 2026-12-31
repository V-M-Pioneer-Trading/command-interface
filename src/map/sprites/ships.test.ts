import { describe, expect, it } from "vitest";
import art from "./shipArt.json";
import { getSprite } from "./registry";
import { bigShipSpriteId, frameOfType, liveryOf, shipDrawing, shipSpriteId } from "./ships";
import type { Sprite } from "./pixel";

/** CRC-32 of each frame's rows of `docs/design/command-interface-redesign/art/ship-art.json` (meta), joined by "|". */
const PINNED: Record<string, number> = {
  PROBE: 0x98bff1e3,
  DRONE: 0xfc9eadc7,
  INTERCEPTOR: 0x41e62df6,
  RACER: 0x4f6d4050,
  FIGHTER: 0x2f619eb3,
  FRIGATE: 0xca7cf7b8,
  SHUTTLE: 0x15b41aca,
  EXPLORER: 0x7a2a107f,
  MINER: 0x6feb3520,
  LIGHT_FREIGHTER: 0xbaef5ba4,
  HEAVY_FREIGHTER: 0x9a459fd5,
  TRANSPORT: 0xab130053,
  DESTROYER: 0x5eb6ab6d,
  CRUISER: 0x0e06cf8e,
  CARRIER: 0x15ac6717,
  BULK_FREIGHTER: 0x29ca1bbb,
};
const FRAMES = Object.keys(PINNED).map((k) => `FRAME_${k}`);

/** The sprite painted back onto a grid of fills. */
function paint(sprite: Sprite): (string | null)[][] {
  const grid = Array.from({ length: sprite.size }, () => new Array<string | null>(sprite.size).fill(null));
  for (const r of sprite.rects) {
    for (let y = r.y; y < r.y + r.h; y += 1) {
      const row = grid[y];
      if (row) for (let x = r.x; x < r.x + r.w; x += 1) row[x] = r.fill;
    }
  }
  return grid;
}

const sprite = (id: string): Sprite => {
  const s = getSprite(id);
  if (!s) throw new Error(`no sprite ${id}`);
  return s;
};

function crc32(text: string): number {
  let crc = 0xffffffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const fills = (id: string) => new Set(sprite(id).rects.map((r) => r.fill));

describe("frame sprites", () => {
  it("has the 16 grids of ship-art.json, one per frame", () => {
    const rows: Record<string, string[]> = art.frames.rows;
    expect(Object.keys(rows).sort()).toEqual(Object.keys(PINNED).sort());
    for (const [frame, pinned] of Object.entries(PINNED)) expect([frame, crc32((rows[frame] ?? []).join("|"))]).toEqual([frame, pinned]);
  });

  it.each(Object.keys(PINNED))("draws %s cell for cell, centred", (frame) => {
    const rows = (art.frames.rows as Record<string, string[]>)[frame] ?? [];
    const drawn = sprite(shipSpriteId(`FRAME_${frame}`, "VNM-1"));
    const grid = paint(drawn);
    const width = rows[0]?.length ?? 0;
    expect(drawn.size).toBe(Math.max(width, rows.length));
    const left = Math.floor((drawn.size - width) / 2);
    const top = Math.floor((drawn.size - rows.length) / 2);
    const painted = grid.map((r, y) => r.map((fill, x) => (fill === null ? "." : rows[y - top]?.[x - left] === "." ? "!" : "#")).join(""));
    const wanted = grid.map((r, y) => r.map((_, x) => ((rows[y - top]?.[x - left] ?? ".") === "." ? "." : "#")).join(""));
    expect(painted).toEqual(wanted);
  });

  it("draws the fallback for an unknown or missing frame, and no sprite is empty", () => {
    expect(shipSpriteId("FRAME_NOT_A_FRAME")).toBe(shipSpriteId(undefined));
    const known = new Set(FRAMES.map((f) => shipSpriteId(f)));
    expect(known.size).toBe(16);
    expect(known.has(shipSpriteId(undefined))).toBe(false);
    for (const frame of [...FRAMES, undefined]) {
      for (const id of [shipSpriteId(frame), shipSpriteId(frame, "VNM-1"), bigShipSpriteId(frame, "VNM-1", {})]) {
        expect(sprite(id).rects.length).toBeGreaterThan(0);
      }
    }
  });

  it("knows the frame of a ship type a yard lists", () => {
    expect(frameOfType("SHIP_ORE_HOUND")).toBe("FRAME_MINER");
  });
});

describe("livery", () => {
  it("is CRC-32 of the symbol: ramp = hash % 3, accent = (hash >> 3) % 8", () => {
    for (const symbol of ["RADOMSKY-1", "RADOMSKY-2", "VNM-1"]) {
      const hash = crc32(symbol);
      expect(liveryOf(symbol)).toEqual({ ramp: hash % 3, accent: (hash >>> 3) % 8 });
    }
  });

  it("tells two ships of one frame apart, and gives one ship the same colours small and big", () => {
    const [a, b] = ["RADOMSKY-1", "RADOMSKY-2"].map((s) => shipSpriteId("FRAME_FRIGATE", s));
    expect(a).not.toBe(b);
    expect(paint(sprite(a ?? ""))).not.toEqual(paint(sprite(b ?? "")));
    const small = fills(a ?? "");
    const big = fills(bigShipSpriteId("FRAME_FRIGATE", "RADOMSKY-1", {}));
    for (const fill of small) expect(big.has(fill)).toBe(true);
  });

  it("draws a type in a yard in one neutral livery", () => {
    const hull: readonly string[] = art.livery.hullRamps[0] ?? [];
    const colours = [...fills(shipSpriteId("FRAME_FRIGATE"))];
    const fixed: string[] = Object.values(art.frames.fixed);
    expect(colours.every((c) => hull.includes(c) || fixed.includes(c))).toBe(true);
  });

  it("has no translucent or nav-status colour", () => {
    expect([...fills(shipSpriteId("FRAME_FRIGATE", "VNM-1"))].some((c) => c.includes("currentColor") || c.includes("var("))).toBe(false);
  });
});

describe("big top view", () => {
  const big = (mounts: string[], modules: string[] = []) =>
    bigShipSpriteId("FRAME_FRIGATE", "VNM-1", { mounts: mounts.map((symbol) => ({ symbol })), modules: modules.map((symbol) => ({ symbol })) });

  it.each([
    ["MOUNT_MINING_LASER_II", "MODULE_X", "#fff2b0"],
    ["MOUNT_GAS_SIPHON_I", "MODULE_X", "#57e0d8"],
    ["MOUNT_SURVEYOR_I", "MODULE_X", "#a9b4ff"],
    ["MOUNT_SENSOR_ARRAY_I", "MODULE_X", "#cc88ff"],
    ["MOUNT_TURRET_I", "MODULE_X", "#dd4444"],
    ["MOUNT_LASER_CANNON_I", "MODULE_X", "#dd4444"],
    ["MOUNT_MISSILE_LAUNCHER_I", "MODULE_X", "#dd4444"],
    ["X", "MODULE_CARGO_HOLD_II", "#d6b473"],
    ["X", "MODULE_MINERAL_PROCESSOR_I", "#ff9966"],
    ["X", "MODULE_GAS_PROCESSOR_I", "#57e0d8"],
    ["X", "MODULE_CREW_QUARTERS_I", "#ffe9a8"],
    ["X", "MODULE_SCIENCE_LAB_I", "#f5f6fa"],
    ["X", "MODULE_JUMP_DRIVE_I", "#cc88ff"],
    ["X", "MODULE_WARP_DRIVE_I", "#7788ff"],
    ["X", "MODULE_SHIELD_GENERATOR_I", "#7788ff"],
  ])("marks %s %s", (mount, module, colour) => {
    const bare = paint(sprite(big([])));
    const fitted = paint(sprite(big([mount], [module])));
    expect(fitted).not.toEqual(bare);
    expect(fitted.flat()).toContain(colour);
  });

  it("is three cells to one of the small sprite, and the same id whatever the order of the fit", () => {
    expect(sprite(big([])).size).toBeGreaterThanOrEqual(sprite(shipSpriteId("FRAME_FRIGATE", "VNM-1")).size * 3);
    expect(big(["MOUNT_TURRET_I", "MOUNT_SURVEYOR_I"])).toBe(big(["MOUNT_SURVEYOR_I", "MOUNT_TURRET_I"]));
    expect(getSprite(big([]))).toBe(getSprite(big([])));
  });

  it("writes only whole cells inside the sprite, for a fully fitted ship of every frame", () => {
    const all = Object.keys(art.parts.symbolContains).map((k) => ({ symbol: `X_${k}_III` }));
    for (const frame of FRAMES) {
      const s = sprite(bigShipSpriteId(frame, "VNM-1", { mounts: all, modules: all }));
      for (const r of s.rects) {
        expect([r.x, r.y, r.w, r.h].every(Number.isInteger)).toBe(true);
        expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= s.size && r.y + r.h <= s.size).toBe(true);
      }
    }
  });
});

describe("drawn size", () => {
  const ship = (frame: string) => ({ symbol: "VNM-1", frame: { symbol: frame }, mounts: [], modules: [] });

  it("draws every frame clearly larger than the 13 to 20 px of before, bigger frames bigger, the big view twice that", () => {
    expect(shipDrawing(ship("FRAME_PROBE"), false).hullPx).toBeGreaterThanOrEqual(22);
    expect(shipDrawing(ship("FRAME_CARRIER"), false).hullPx).toBeGreaterThanOrEqual(34);
    expect(shipDrawing(ship("FRAME_BULK_FREIGHTER"), false).hullPx).toBeGreaterThan(shipDrawing(ship("FRAME_PROBE"), false).hullPx);
    expect(shipDrawing(ship("FRAME_PROBE"), true).hullPx).toBe(shipDrawing(ship("FRAME_PROBE"), false).hullPx * 2);
  });
});
