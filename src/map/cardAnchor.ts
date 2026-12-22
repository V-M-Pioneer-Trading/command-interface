/** The card's fixed width, px: wide enough for its tags, narrow enough to leave the map in view. */
export const CARD_WIDTH_PX = 260;
/** What the card's height is taken as when it is kept inside the canvas (it grows with its text; this is the tall end). */
export const CARD_HEIGHT_PX = 150;
/** Room kept between the card and the edge of the canvas, px. */
const EDGE_PX = 8;

/**
 * Where a place's card sits on the canvas, in canvas px. The card opens on the side of the place with more room (a tie
 * goes right), `gap` px away from the place's centre (its drawn radius plus a margin, so the place itself stays
 * visible), centred on it vertically and kept inside the canvas.
 *
 * `shortcut:` the height is a constant, not measured; measure it if the card ever grows past `CARD_HEIGHT_PX`.
 */
export function cardAnchor(
  pos: { x: number; y: number },
  canvas: { width: number; height: number },
  gap: number,
  card: { width: number; height: number } = { width: CARD_WIDTH_PX, height: CARD_HEIGHT_PX },
): { left: number; top: number; side: "left" | "right" } {
  const side = pos.x > canvas.width - pos.x ? "left" : "right";
  const left = side === "right" ? pos.x + gap : pos.x - gap - card.width;
  const top = Math.min(Math.max(pos.y - card.height / 2, EDGE_PX), Math.max(EDGE_PX, canvas.height - card.height - EDGE_PX));
  return { left, top, side };
}
