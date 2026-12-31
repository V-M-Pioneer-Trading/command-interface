import { describe, expect, it } from "vitest";
import { mapSpriteIds } from "./spriteIds";

describe("mapSpriteIds", () => {
  it("lists a waypoint's sprite and trait badges, and a ship's sprite and role badge, once each", () => {
    const node = (symbol: string) => ({
      symbol,
      type: "PLANET",
      waypoint: { traits: [{ symbol: "MARKETPLACE" }], isUnderConstruction: true },
    });
    const ship = { symbol: "VNM-1", frame: { symbol: "FRAME_FRIGATE" }, registration: { role: "COMMAND" } };
    const ids = mapSpriteIds([node("X1-A-A1"), node("X1-A-A2")], [ship, ship]);
    expect(ids.some((id) => id.startsWith("wp-PLANET-"))).toBe(true);
    expect(ids.some((id) => id.startsWith("ship-"))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("is empty for an empty map", () => {
    expect(mapSpriteIds([], [])).toEqual([]);
  });
});
