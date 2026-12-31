import { describe, expect, it } from "vitest";
import art from "./goodsArt.json";
import { goodSpriteId } from "./goods";
import { getSprite } from "./registry";
import type { Sprite } from "./pixel";

/**
 * CRC-32 of a good's grid in its colours, taken from `docs/design/command-interface-redesign/art/goods-art.json` (meta):
 * each cell is its colour or ".", cells joined by ",", rows by "|".
 */
const PINNED: Record<string, number> = {
  IRON_ORE: 0xd80dd713,
  COPPER: 0x333b9a06,
  FUEL: 0x92dd4e97,
  FOOD: 0x6fa5b654,
  SHIP_PARTS: 0x989c9756,
  CULTURAL_ARTIFACTS: 0xc8ec7198,
};

const crc32 = (text: string): number => {
  let crc = 0xffffffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
};

function gridOf({ size, rects }: Sprite): string {
  const grid = Array.from({ length: size }, () => Array<string>(size).fill("."));
  for (const r of rects)
    for (let x = r.x; x < r.x + r.w; x += 1) for (let y = r.y; y < r.y + r.h; y += 1) (grid[y] ?? [])[x] = r.fill;
  return grid.map((row) => row.join(",")).join("|");
}

const sprite = (symbol: string): Sprite => {
  const found = getSprite(goodSpriteId(symbol) ?? "");
  if (!found) throw new Error(`no sprite for ${symbol}`);
  return found;
};

describe("good sprites", () => {
  it("draws each of the 72 goods of the art, 12 x 12", () => {
    expect(art.order).toHaveLength(72);
    expect(Object.keys(art.goods).sort()).toEqual([...art.order].sort());
    for (const symbol of art.order) {
      expect(sprite(symbol).size).toBe(12);
      expect(sprite(symbol).rects.length).toBeGreaterThan(0);
    }
  });

  it.each(Object.entries(PINNED))("draws %s as the art file has it", (symbol, crc) => {
    expect(crc32(gridOf(sprite(symbol)))).toBe(crc);
  });

  it("has no sprite for a good the table does not know", () => {
    expect(goodSpriteId("UNOBTAINIUM")).toBeNull();
    expect(goodSpriteId("toString")).toBeNull();
    expect(getSprite("good-UNOBTAINIUM")).toBeNull();
  });
});
