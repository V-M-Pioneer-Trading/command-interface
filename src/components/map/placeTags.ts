import { blurbOf, typeWords } from "../system/typeCopy";

/** The slice of a waypoint the card reads: stored data only. */
export interface PlaceWaypoint {
  symbol: string;
  type: string;
  traits: readonly { symbol: string }[];
  /** The game puts a `faction` object on a waypoint that has one; the generated type does not declare it. */
}

export interface PlaceTags {
  /** What the place has: Market, Shipyard, Jump gate, Faction base, Mining, a deposit trait. Each a known trait of the stored row. */
  has: string[];
  /** What the place lacks, said only where the row is charted (an answered list): No market. */
  lacks: string[];
  /** One line of what we know: the place's type in words, or that it is not charted so its traits are not known. */
  know: string;
}

const MINING_TYPES: ReadonlySet<string> = new Set(["ASTEROID", "ENGINEERED_ASTEROID", "ASTEROID_BASE"]);
const wordsOf = (symbol: string) => {
  const words = symbol.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const hasFaction = (w: object): boolean => "faction" in w && typeof w.faction === "object" && w.faction !== null;

/**
 * The tags of a place's card, from its stored waypoint row alone (never a market, a survey or a price: a deposit is
 * named only when the row carries its trait). An uncharted place has traits nobody has read, so it has no tags and
 * lacks nothing: "not known" is said, never "no market".
 */
export function placeTags(waypoint: PlaceWaypoint): PlaceTags {
  const traits = new Set(waypoint.traits.map((t) => t.symbol));
  if (traits.has("UNCHARTED")) {
    return { has: [], lacks: [], know: `${typeWords(waypoint.type)}, not charted yet: what is there is not known.` };
  }
  const has: string[] = [];
  if (traits.has("MARKETPLACE")) has.push("Market");
  if (traits.has("SHIPYARD")) has.push("Shipyard");
  if (waypoint.type === "JUMP_GATE") has.push("Jump gate");
  if (hasFaction(waypoint)) has.push("Faction base");
  const deposits = waypoint.traits.map((t) => t.symbol).filter((s) => s.endsWith("_DEPOSITS"));
  if (MINING_TYPES.has(waypoint.type) || deposits.length > 0) has.push("Mining");
  for (const d of deposits) has.push(wordsOf(d.replace(/_DEPOSITS$/, "")));
  const lacks = traits.has("MARKETPLACE") ? [] : ["No market"];
  return { has, lacks, know: blurbOf(waypoint.type) };
}
