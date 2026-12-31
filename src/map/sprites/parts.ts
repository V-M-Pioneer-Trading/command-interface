/**
 * The glyph of a part (module, mount, engine, reactor), from the table of `shipArt.json`: a part is of the kind whose
 * key its game symbol contains. A sprite is a square two cells wider than the glyph, the glyph centred at the top, one
 * empty row under it and the tier's pips in the last one. Built on first use and cached by id.
 */

import art from "./shipArt.json";
import { spriteFromRows, type Sprite } from "./pixel";

const GLYPHS: Record<string, string[]> = art.parts.glyphs;
const PART_KEYS = Object.entries(art.parts.symbolContains);
/** A kind's key starts with a letter that says which colour it takes. */
const COLOURS: Record<string, string> = {
  m: art.parts.kindColours.module,
  t: art.parts.kindColours.mount,
  e: art.parts.kindColours.engine,
  r: art.parts.kindColours.reactor,
};
/** The columns of a tier's pips in the 9 wide square; a part without a tier has none. */
const PIPS = [".........", "....o....", "...o.o...", "..o.o.o.."];

/** The kind of part a symbol names and its tier (the roman numeral at its end, 0 without one); `null` if unknown. */
export function partOf(symbol: string): { kind: string; tier: number } | null {
  const kind = PART_KEYS.find(([key]) => symbol.includes(key))?.[1];
  return kind === undefined ? null : { kind, tier: /_(I{1,3})$/.exec(symbol)?.[1]?.length ?? 0 };
}

export function partSpriteId(symbol: string | undefined): string | null {
  const part = symbol === undefined ? null : partOf(symbol);
  return part && `part-${part.kind}-${String(part.tier)}`;
}

const built = new Map<string, Sprite>();

/** The part sprite an id names; `null` for an id that is no part's. */
export function partSprite(id: string): Sprite | null {
  const known = built.get(id);
  if (known) return known;
  const [prefix, kind = "", tier] = id.split("-");
  const glyph = GLYPHS[kind];
  const pips = PIPS[Number(tier)];
  if (prefix !== "part" || glyph === undefined || pips === undefined) return null;
  const rows = [...glyph.map((row) => `.${row}.`), ".".repeat(pips.length), pips];
  const sprite = spriteFromRows(id, rows, { x: COLOURS[kind.charAt(0)] ?? "", o: art.parts.highlight });
  built.set(id, sprite);
  return sprite;
}
