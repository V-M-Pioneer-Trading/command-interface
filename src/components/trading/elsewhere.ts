import type { Market } from "../../api/marketService";
import { marketRows, type MarketRow } from "./tradingView";

/** What the ship would do with the good: it sells at a market's `sellPrice` ("buys at") and buys at its `purchasePrice` ("sells at"). */
export type Side = "sell" | "buy";

const priceOf = (side: Side, row: MarketRow): number | null => (side === "sell" ? row.buysAt : row.sellsAt);

/**
 * One good at a system's stored markets but `exclude` (the one the card already states): those with a price, how many
 * trade it with no price read, and whether any market of the system has a price at all.
 */
export function elsewhereOf(markets: readonly Market[], good: string, exclude: string | undefined) {
  const others = marketRows(markets, good).filter((r) => r.symbol !== exclude);
  const rows = others.filter((r) => r.sellsAt !== null);
  return { rows, unpriced: others.length - rows.length, anyPrices: markets.some((m) => (m.tradeGoods?.length ?? 0) > 0) };
}

export type Where = { here: true; price: number } | { here: false; row: MarketRow; price: number; distance: number | null };

/** The best price for that side, the nearer market on a tie; "here" when the price here is no worse. No profit is computed. */
export function whereToGo(side: Side, rows: readonly MarketRow[], herePrice: number | undefined, distanceTo: (symbol: string) => number | null): Where | null {
  const sign = side === "sell" ? -1 : 1;
  const [best] = rows
    .flatMap((row) => {
      const price = priceOf(side, row);
      return price === null ? [] : [{ here: false as const, row, price, distance: distanceTo(row.symbol) }];
    })
    .sort((a, b) => sign * (a.price - b.price) || (a.distance ?? Infinity) - (b.distance ?? Infinity));
  if (best === undefined) return null;
  return herePrice !== undefined && sign * (herePrice - best.price) <= 0 ? { here: true, price: herePrice } : best;
}
