import { partSpriteId } from "../../map/sprites/parts";
import { getSprite } from "../../map/sprites/registry";
import { SpriteRects } from "../map/SpriteRects";

/**
 * A sprite outside the map. It draws its own rects (no `<defs>` needed, no id in the document) and is hidden from a
 * screen reader: the name stands beside it or in the label of its control.
 *
 * `size` (a ship): `size` px square, cropped to what the sprite draws (the big view keeps room for marks that may
 * not be there). `scale` (a glyph): the whole grid at a whole number of px per cell, so the pixels stay sharp.
 */
export function SpriteIcon({ id, size, scale }: { id: string } & ({ size: number; scale?: never } | { scale: number; size?: never })) {
  const sprite = getSprite(id);
  if (!sprite) return null;
  let viewBox = `0 0 ${String(sprite.size)} ${String(sprite.size)}`;
  if (size !== undefined) {
    const left = Math.min(...sprite.rects.map((r) => r.x));
    const top = Math.min(...sprite.rects.map((r) => r.y));
    const width = Math.max(...sprite.rects.map((r) => r.x + r.w)) - left;
    const height = Math.max(...sprite.rects.map((r) => r.y + r.h)) - top;
    const side = Math.max(width, height);
    viewBox = `${String(left - (side - width) / 2)} ${String(top - (side - height) / 2)} ${String(side)} ${String(side)}`;
  }
  const px = size ?? sprite.size * scale;
  return (
    <svg
      className={size === undefined ? "lcars-glyph" : "lcars-ship-sprite"}
      data-sprite={id}
      width={px}
      height={px}
      viewBox={viewBox}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <SpriteRects rects={sprite.rects} />
    </svg>
  );
}

/** The glyph of a part, `scale` px per cell; nothing for a symbol the art does not know. */
export function PartGlyph({ symbol, scale }: { symbol: string | undefined; scale: number }) {
  const id = partSpriteId(symbol);
  return id === null ? null : <SpriteIcon id={id} scale={scale} />;
}
