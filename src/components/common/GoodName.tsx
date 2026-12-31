import type { ReactNode } from "react";
import { goodSpriteId } from "../../map/sprites/goods";
import { partSpriteId } from "../../map/sprites/parts";
import { frameOfType, shipSpriteId } from "../../map/sprites/ships";
import { SpriteIcon } from "./SpriteIcon";
import "./GoodName.css";

/** 24 px in a list, 48 px on a card (meta#586). */
type GoodSize = 24 | 48;

function GoodSprite({ symbol, size }: { symbol: string; size: GoodSize }) {
  const good = goodSpriteId(symbol);
  // The whole 12 x 12 grid at a whole number of px per cell.
  if (good !== null) return <SpriteIcon id={good} scale={size / 12} />;
  const id = shipOrPartId(symbol);
  return id === null ? null : <SpriteIcon id={id} size={size} />;
}

/** A frame, part or ship sold as a good draws from the ship art; `null` for one the art does not know. */
function shipOrPartId(symbol: string): string | null {
  if (/^(MODULE|MOUNT|ENGINE|REACTOR)_/.test(symbol)) return partSpriteId(symbol);
  const frame = symbol.startsWith("FRAME_") ? symbol : frameOfType(symbol);
  if (frame === undefined) return null;
  const id = shipSpriteId(frame);
  // An unknown frame would draw the plain hull, which says nothing about the good.
  return id === shipSpriteId(undefined) ? null : id;
}

/**
 * A good's name with its sprite in front, for every list and card that names a good. The sprite is silent, so the name
 * is read once. `children` are the words shown where they are not the symbol itself. A good without art is its words.
 */
export function GoodName({ symbol, size, children }: { symbol: string; size: GoodSize; children?: ReactNode }) {
  return (
    <span className="lcars-good">
      <GoodSprite symbol={symbol} size={size} />
      {children ?? symbol}
    </span>
  );
}
