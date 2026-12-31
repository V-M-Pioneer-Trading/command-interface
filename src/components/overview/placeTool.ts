import { NotStoredError } from "../../api/client";
import type { Market } from "../../api/navigationService";
import type { Ship } from "../../api/agentService";
import { formatNumber } from "../../utils/formatNumber";

/** What the middle of the Overview shows for a picked place: the map, or one of its two tools. */
export type PlaceTool = "map" | "market" | "shipyard";

/** What we know of a place's market without asking: nothing read, a read that found nothing stored, or the stored answer. */
export type MarketKnown = { state: "unread" } | { state: "never" } | { state: "read"; goods: number; priced: boolean };

/** The known state of a market from the cache entry of its read: no entry, a miss (401: never read) or the stored answer. */
export function marketKnown(read: { data?: Market | undefined; error?: unknown }): MarketKnown {
  if (read.data !== undefined) {
    const priced = (read.data.tradeGoods ?? []).length;
    return { state: "read", goods: priced > 0 ? priced : goodsOf(read.data).length, priced: priced > 0 };
  }
  return read.error instanceof NotStoredError ? { state: "never" } : { state: "unread" };
}

/** One line of the market's state, with no age (the store does not send one): the Market row's subtitle and the panel's line. */
export function marketWords(known: MarketKnown): string {
  switch (known.state) {
    case "unread":
      return "Prices not read yet";
    case "never":
      return "No stored prices";
    case "read":
      return `${String(known.goods)} ${known.goods === 1 ? "good" : "goods"} · ${known.priced ? "stored prices" : "no prices"}`;
  }
}

export interface ToolRow {
  tool: PlaceTool;
  label: string;
  subtitle: string;
  /** Why the row does nothing; undefined: it can be chosen. */
  dim?: string;
}

const NOT_CHARTED = "Not charted: not known";

/**
 * The three rows of a picked place. A place without a market or a yard keeps that row, dim, with its reason; an uncharted
 * place has traits nobody has read, so both rows say "not known", never "no market".
 */
export function toolRows(traits: readonly string[], known: MarketKnown): ToolRow[] {
  const uncharted = traits.includes("UNCHARTED");
  const row = (tool: PlaceTool, label: string, has: boolean, none: string, subtitle: string): ToolRow => {
    if (uncharted) return { tool, label, subtitle: NOT_CHARTED, dim: NOT_CHARTED };
    return has ? { tool, label, subtitle } : { tool, label, subtitle: none, dim: none };
  };
  return [
    { tool: "map", label: "Map", subtitle: "Pan and zoom the system" },
    row("market", "Market", traits.includes("MARKETPLACE"), "No market here", marketWords(known)),
    row("shipyard", "Shipyard", traits.includes("SHIPYARD"), "No shipyard here", "Buy a ship here"),
  ];
}

export interface GoodRow {
  symbol: string;
  /** What a ship pays to buy one here; undefined: nobody read a price. */
  pay: number | undefined;
  /** What a ship gets for selling one here; undefined: nobody read a price. */
  get: number | undefined;
}

/** The goods a read market lists: priced ones from `tradeGoods`; with none, the goods it trades without prices. */
export function goodsOf(market: Market): GoodRow[] {
  const priced = market.tradeGoods ?? [];
  if (priced.length > 0) return priced.map((g) => ({ symbol: g.symbol, pay: g.purchasePrice, get: g.sellPrice }));
  const symbols = [...(market.imports ?? []), ...(market.exports ?? []), ...(market.exchange ?? [])].flatMap((g) => (g.symbol === undefined ? [] : [g.symbol]));
  return [...new Set(symbols)].map((symbol) => ({ symbol, pay: undefined, get: undefined }));
}

const credits = (n: number | undefined) => (n === undefined ? "not read" : formatNumber(n));

/** The card's two prices of the picked good. A price nobody read is said so, never a number. */
export function priceWords(good: GoodRow): { pay: string; get: string } {
  return { pay: `Sells at ${credits(good.pay)}`, get: `Buys at ${credits(good.get)}` };
}

/** "Elsewhere" words of one other market that lists the good: `X1-A-B2 sells at 120 · buys at 100`. Same words as the Cargo tool's line. */
export function elsewhereWords(waypoint: string, good: GoodRow | undefined): string[] {
  return good?.pay === undefined || good.get === undefined ? [] : [`${waypoint} sells at ${formatNumber(good.pay)} · buys at ${formatNumber(good.get)}`];
}

/** Our ships docked at the place with the good aboard: the card links to each one's Cargo tool. */
export function shipsWithGood(ships: readonly Ship[], place: string, good: string): Ship[] {
  return ships.filter(
    (s) => s.nav.status === "DOCKED" && s.nav.waypointSymbol === place && (s.cargo.inventory ?? []).some((i) => i.symbol === good && i.units > 0),
  );
}
