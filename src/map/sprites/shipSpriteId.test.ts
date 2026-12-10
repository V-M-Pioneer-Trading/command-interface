import { describe, expect, it } from "vitest";
import { SHIP_SPRITES, shipFamily, shipSpriteId } from "./ships";

describe("shipSpriteId", () => {
  it("names a sprite that is defined, for any frame, known or not", () => {
    const defined = new Set(SHIP_SPRITES.map((s) => s.id));
    for (const frame of ["FRAME_PROBE", "FRAME_MINER", "FRAME_NOT_A_FRAME", undefined]) {
      expect(defined.has(shipSpriteId(frame))).toBe(true);
    }
    expect(shipSpriteId("FRAME_PROBE")).toBe(`ship-${shipFamily("FRAME_PROBE")}`);
  });
});
