import { getSprite } from "../../map/sprites/registry";
import { SpriteRects } from "../map/SpriteRects";

/**
 * A ship's sprite outside the map, `size` px square, cropped to what it draws (the big view keeps room for marks that
 * may not be there). It draws its own rects: no `<defs>` needed and no id in the document.
 */
export function ShipSprite({ id, size }: { id: string; size: number }) {
  const sprite = getSprite(id);
  if (!sprite) return null;
  const left = Math.min(...sprite.rects.map((r) => r.x));
  const top = Math.min(...sprite.rects.map((r) => r.y));
  const width = Math.max(...sprite.rects.map((r) => r.x + r.w)) - left;
  const height = Math.max(...sprite.rects.map((r) => r.y + r.h)) - top;
  const side = Math.max(width, height);
  return (
    <svg
      className="lcars-ship-sprite"
      data-sprite={id}
      width={size}
      height={size}
      viewBox={`${String(left - (side - width) / 2)} ${String(top - (side - height) / 2)} ${String(side)} ${String(side)}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <SpriteRects rects={sprite.rects} />
    </svg>
  );
}
