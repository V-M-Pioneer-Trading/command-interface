/**
 * The sprite of a trade good, 12 x 12 with a palette of its own, from `goodsArt.json`: the runtime copy of meta's
 * `docs/design/command-interface-redesign/art/goods-art.json`. Ship parts and ships sold as goods are not in it; they
 * draw from the ship art. Built on first use and cached by id.
 */

import art from "./goodsArt.json";
import { spriteFromRows, type Sprite } from "./pixel";

const GOODS: Record<string, { rows: string[]; palette: Record<string, string> }> = art.goods;
const PREFIX = "good-";

export function goodSpriteId(symbol: string): string | null {
  return Object.hasOwn(GOODS, symbol) ? `${PREFIX}${symbol}` : null;
}

const built = new Map<string, Sprite>();

/** The good sprite an id names; `null` for an id that is no good's. */
export function goodSprite(id: string): Sprite | null {
  const known = built.get(id);
  if (known) return known;
  const symbol = id.slice(PREFIX.length);
  const good = id.startsWith(PREFIX) && Object.hasOwn(GOODS, symbol) ? GOODS[symbol] : undefined;
  if (!good) return null;
  const sprite = spriteFromRows(id, good.rows, good.palette);
  built.set(id, sprite);
  return sprite;
}
