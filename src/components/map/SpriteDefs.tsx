import { memo } from "react";
import { getSprite } from "../../map/sprites/registry";
import { SpriteRects } from "./SpriteRects";

/**
 * Emits one `<symbol>` per sprite actually on screen. Rects are pre-merged, so
 * a 16x16 shaded planet is ~50 nodes rather than 256, and `crispEdges` keeps
 * the pixel boundaries hard at every zoom level instead of antialiasing them
 * into mush. Memoised: a ship under way moves every frame, the sprites do not.
 */
export const SpriteDefs = memo(function SpriteDefs({ ids }: { ids: string[] }) {
  return (
    <defs>
      {ids.map((id) => {
        const sprite = getSprite(id);
        if (!sprite) return null;
        return (
          <symbol key={id} id={id} viewBox={`0 0 ${String(sprite.size)} ${String(sprite.size)}`} shapeRendering="crispEdges">
            <SpriteRects rects={sprite.rects} />
          </symbol>
        );
      })}
    </defs>
  );
});
