import { partSpriteId } from "../../map/sprites/parts";
import { frameOfType, shipSpriteId } from "../../map/sprites/ships";

/** A frame, part or ship sold as a good draws from the ship art; `null` for one the art does not know. */
export function shipOrPartId(symbol: string): string | null {
  if (/^(MODULE|MOUNT|ENGINE|REACTOR)_/.test(symbol)) return partSpriteId(symbol);
  const frame = symbol.startsWith("FRAME_") ? symbol : frameOfType(symbol);
  if (frame === undefined) return null;
  const id = shipSpriteId(frame);
  // An unknown frame would draw the plain hull, which says nothing about the good.
  return id === shipSpriteId(undefined) ? null : id;
}
