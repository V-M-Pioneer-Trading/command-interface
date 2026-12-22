import { describe, expect, it } from "vitest";
import { cardAnchor } from "./cardAnchor";

const canvas = { width: 1000, height: 600 };
const card = { width: 200, height: 100 };

describe("cardAnchor", () => {
  it("opens on the right of a place in the left half, gap away, centred vertically", () => {
    expect(cardAnchor({ x: 300, y: 300 }, canvas, 20, card)).toEqual({ left: 320, top: 250, side: "right" });
  });

  it("opens on the left of a place in the right half, so the card's right edge is gap before the place", () => {
    expect(cardAnchor({ x: 700, y: 300 }, canvas, 20, card)).toEqual({ left: 480, top: 250, side: "left" });
  });

  it("the middle goes right; the side with more room wins right up to the edges", () => {
    expect(cardAnchor({ x: 500, y: 300 }, canvas, 10, card).side).toBe("right");
    expect(cardAnchor({ x: 501, y: 300 }, canvas, 10, card).side).toBe("left");
    expect(cardAnchor({ x: 990, y: 300 }, canvas, 10, card).left).toBe(780);
  });

  it("never leaves the canvas vertically", () => {
    expect(cardAnchor({ x: 300, y: 5 }, canvas, 20, card).top).toBe(8);
    expect(cardAnchor({ x: 300, y: 595 }, canvas, 20, card).top).toBe(600 - 100 - 8);
  });

  it("the card clears the place: its near edge is at least the gap away", () => {
    for (const x of [10, 400, 500, 501, 900]) {
      const a = cardAnchor({ x, y: 300 }, canvas, 25, card);
      const near = a.side === "right" ? a.left - x : x - (a.left + card.width);
      expect(near).toBe(25);
    }
  });
});
