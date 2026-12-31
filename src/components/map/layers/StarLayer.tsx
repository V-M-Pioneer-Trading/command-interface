import { iconLocalSize, type Point } from "../../../map/viewport";
import { STAR_BASE_SIZE, starSpriteId } from "../../../map/sprites/stars";

/** The system's star (meta#591), decoration only: it takes no pointer, so a click on it is a click on empty map. */
export function StarLayer({ at, type, scale }: { at: Point; type: string | null | undefined; scale: number }) {
  const size = iconLocalSize(STAR_BASE_SIZE, scale);
  return (
    <use
      className="lcars-map__star"
      href={`#${starSpriteId(type)}`}
      x={at.x - size / 2}
      y={at.y - size / 2}
      width={size}
      height={size}
      pointerEvents="none"
      aria-hidden="true"
    />
  );
}
