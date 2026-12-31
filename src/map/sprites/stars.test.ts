import { describe, expect, it } from "vitest";
import { getSprite } from "./registry";
import { NEUTRAL_STAR_ID, SYSTEM_TYPES, starSpriteId } from "./stars";

/** The game's `SystemType` enum (spacetraders-api-docs `models/SystemType.json`); the service's schema says only `string`. */
const GAME_TYPES = [
  "NEUTRON_STAR", "RED_STAR", "ORANGE_STAR", "BLUE_STAR", "YOUNG_STAR",
  "WHITE_DWARF", "BLACK_HOLE", "HYPERGIANT", "NEBULA", "UNSTABLE",
];

const look = (id: string) => {
  const sprite = getSprite(id);
  if (!sprite) throw new Error(`no sprite ${id}`);
  return JSON.stringify(sprite.rects);
};

describe("star sprites (meta#591)", () => {
  it("lists every system type of the game", () => {
    expect([...SYSTEM_TYPES].sort()).toEqual([...GAME_TYPES].sort());
  });

  it("has a look of its own for every type, none the neutral one", () => {
    const looks = GAME_TYPES.map((type) => look(starSpriteId(type)));
    for (const rects of looks) expect(rects).not.toBe("[]");
    expect(new Set([...looks, look(NEUTRAL_STAR_ID)]).size).toBe(GAME_TYPES.length + 1);
  });

  it.each([undefined, null, "", "PINK_STAR", "toString"])("draws the neutral star for %j", (type) => {
    expect(starSpriteId(type)).toBe(NEUTRAL_STAR_ID);
    expect(look(NEUTRAL_STAR_ID)).not.toBe("[]");
  });
});
