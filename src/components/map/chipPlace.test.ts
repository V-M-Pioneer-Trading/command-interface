import { describe, expect, it } from "vitest";
import type { Ship } from "../../api/agentService";
import type { Arranged, Box } from "../../map/shipCrowds";
import { chipBox, chipOf, placeChips } from "./chipPlace";

const ship = (symbol: string, x: number, y: number, compact = false): Arranged<Ship> => ({
  ship: { symbol, registration: { role: "COMMAND" }, nav: { status: "IN_ORBIT" }, frame: { symbol: "FRAME_PROBE" }, mounts: [], modules: [] } as unknown as Ship,
  pos: { x, y, angle: 0, side: -1 },
  label: "full",
  compact,
});
const CANVAS = { left: 0, top: 0, right: 400, bottom: 300 };

type Around = Partial<Parameters<typeof placeChips>[1]>;
const place = (ships: Arranged<Ship>[], around: Around = {}) =>
  placeChips(ships, { scale: 1, picked: null, canvas: CANVAS, words: [], blocks: [], moving: new Set(), ...around });

const box = (a: Arranged<Ship>, chips: ReturnType<typeof placeChips>) => {
  const at = chips.get(a.ship.symbol);
  if (!at) throw new Error("no chip");
  return chipBox(a, false, 1, at);
};
const hull = (a: Arranged<Ship>): Box => {
  const { clear } = chipOf(a, false, 1);
  return { left: a.pos.x + clear.left, right: a.pos.x + clear.right, top: a.pos.y + clear.top, bottom: a.pos.y + clear.bottom };
};
/** Which side of its ship a chip is on. */
const side = (a: Arranged<Ship>, chip: Box) => {
  const h = hull(a);
  if (chip.left >= h.right) return "right";
  if (chip.right <= h.left) return "left";
  return chip.top >= h.bottom ? "under" : chip.bottom <= h.top ? "above" : "over";
};
const apart = (a: Box, b: Box) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
const inside = (a: Box) => a.left >= CANVAS.left && a.right <= CANVAS.right && a.top >= CANVAS.top && a.bottom <= CANVAS.bottom;
const words = (...sides: ("right" | "left" | "under" | "above")[]): Box[] => {
  const at = { right: [210, 146, 250, 154], left: [150, 146, 190, 154], under: [196, 160, 204, 176], above: [196, 124, 204, 140] } as const;
  return sides.map((s) => ({ left: at[s][0], top: at[s][1], right: at[s][2], bottom: at[s][3] }));
};

describe("placeChips", () => {
  const lone = ship("VNM-1", 200, 150);

  it.each([
    [[], "right"],
    [["right"], "left"],
    [["right", "left"], "under"],
    [["right", "left", "under"], "above"],
    [["right", "left", "under", "above"], "right"],
  ] as const)("with words on %j the chip goes %s, touching its ship", (taken, expected) => {
    const chip = box(lone, place([lone], { words: words(...taken) }));
    expect(side(lone, chip)).toBe(expected);
    expect(apart(chip, hull(lone))).toBeLessThanOrEqual(4);
  });

  it("does not cover another ship's chip", () => {
    const other = ship("VNM-2", 200, 152);
    const chips = place([lone, other]);
    expect(apart(box(lone, chips), box(other, chips))).toBeGreaterThanOrEqual(0);
    expect(side(other, box(other, chips))).toBe("left");
  });

  it("covers words rather than a crowd's block", () => {
    const chip = box(lone, place([lone], { words: words("left", "under", "above"), blocks: words("right") }));
    expect(side(lone, chip)).toBe("left");
  });

  it.each([
    [398, 150, "left"],
    [2, 298, "right"],
  ] as const)("at the edge (%i, %i) lies wholly inside the canvas, %s", (x, y, expected) => {
    const edge = ship("VNM-1", x, y);
    const chip = box(edge, place([edge]));
    expect(side(edge, chip)).toBe(expected);
    expect(inside(chip)).toBe(true);
    expect(apart(chip, hull(edge))).toBeLessThanOrEqual(4);
  });

  it.each([[2, 2], [398, 2], [398, 298], [2, 298]] as const)("in the corner (%i, %i) slides along its ship until it is inside", (x, y) => {
    const corner = ship("A-LONG-NAMED-SHIP-1", x, y);
    const chip = box(corner, place([corner]));
    expect(inside(chip)).toBe(true);
    expect(apart(chip, hull(corner))).toBeLessThanOrEqual(4);
    expect(side(corner, chip)).not.toBe("over");
  });

  it("puts a chip on a crowd's ring above it, and keeps the others off it", () => {
    const ring = ship("VNM-3", 200, 180, true);
    const chips = place([ring, lone]);
    expect(side(ring, box(ring, chips))).toBe("above");
    expect(apart(box(ring, chips), box(lone, chips))).toBeGreaterThanOrEqual(0);
  });

  it("places a ship under way by the canvas alone, so passing words or chips does not move its chip", () => {
    const under = ship("VNM-4", 200, 150);
    const chips = place([under, lone], { words: words("right"), moving: new Set(["VNM-4"]) });
    expect(side(under, box(under, chips))).toBe("right");
    expect(chips.get("VNM-1")).toEqual(place([lone], { words: words("right") }).get("VNM-1"));
  });
});
