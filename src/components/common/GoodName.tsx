import type { ReactNode } from "react";
import { goodSpriteId } from "../../map/sprites/goods";
import { shipOrPartId } from "./shipOrPartId";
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
