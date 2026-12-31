import type { Rect } from "../../map/sprites/pixel";

export function SpriteRects({ rects }: { rects: readonly Rect[] }) {
  return rects.map((r, i) => (
    <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} fillOpacity={r.opacity === 1 ? undefined : r.opacity} />
  ));
}
