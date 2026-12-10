/**
 * The waypoint types the lists leave out because there are dozens of them: they are picked on the map. (The
 * asteroid base is not one: it has a market.)
 */
export const MAP_ONLY_TYPES: ReadonlySet<string> = new Set(["ASTEROID", "ENGINEERED_ASTEROID"]);

const BLURB: Record<string, string> = {
  PLANET: "A settled world. Planets carry the big markets and most of the trade.",
  GAS_GIANT: "A gas giant. Ships with a siphon and a gas processor draw gas here; nothing is sold.",
  MOON: "A moon in orbit of its planet, at the same place on the chart. Often a small market or a yard.",
  ORBITAL_STATION: "A station in orbit. Built for trade and repairs.",
  FUEL_STATION: "A fuel depot between the worlds. Stop here on long legs.",
  ASTEROID_BASE: "An outpost at the edge of the system.",
  JUMP_GATE: "The jump gate: the way to the neighbouring systems.",
  ASTEROID: "A rock in the belt. Miners extract ore here; there is no market.",
};

/** The type in words: `JUMP_GATE` → "Jump gate". */
export function typeWords(type: string): string {
  const words = type.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One line about what a waypoint of this type is; a type with no line of its own gets a generic one. */
export function blurbOf(type: string): string {
  return BLURB[type] ?? `${typeWords(type)}. Nothing more is known about this kind of place.`;
}

/** A waypoint's symbol without its system's prefix: `X1-PZ26-A1` → `A1`. */
export function shortSymbol(symbol: string, systemSymbol: string): string {
  const prefix = `${systemSymbol}-`;
  return symbol.startsWith(prefix) ? symbol.slice(prefix.length) : symbol;
}
