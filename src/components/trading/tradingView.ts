import type { Market, Opportunity } from "../../api/marketService";
import type { ShipTask } from "../../api/automationService";

/** The planner's freshness default (meta#483). No knob for it is read yet, so it is one constant. */
export const OLD_PRICE_MS = 30 * 60_000;

const ageMs = (readAt: string, now: number): number => now - Date.parse(readAt);

export const isOld = (readAt: string, now: number): boolean => ageMs(readAt, now) > OLD_PRICE_MS;

/** How long ago a price was read. A read time ahead of this browser's clock is "just now", never negative. */
export function ageWords(readAt: string, now: number): string {
  const min = Math.floor(ageMs(readAt, now) / 60_000);
  if (min < 1) return "under 1 min";
  if (min < 120) return `${String(min)} min`;
  const hours = Math.floor(min / 60);
  return hours < 48 ? `${String(hours)} h` : `${String(Math.floor(hours / 24))} d`;
}

export const freshMarkets = (markets: readonly Market[], now: number): number => markets.filter((m) => !isOld(m.readAt, now)).length;

/** The kinds of work the task read knows that are no trade: a contract buys and delivers, as construction does: neither sells. */
const NOT_TRADING = new Set<string>(["mining", "contract", "scout", "construction"]);

/** The ships whose task names this good, bought at this market and sold at that one. */
export function flownBy(row: Opportunity, tasks: readonly ShipTask[]): string[] {
  return tasks
    .filter(
      (t) =>
        !NOT_TRADING.has(t.taskKind) &&
        t.tradeSymbol === row.good &&
        t.marketWaypoint === row.buyWaypointSymbol &&
        t.destinationWaypoint === row.sellWaypointSymbol,
    )
    .map((t) => t.shipSymbol);
}

export const hasOldPrice = (row: Opportunity, now: number): boolean => isOld(row.buyReadAt, now) || isOld(row.sellReadAt, now);

/** `ships` is `undefined` while the task read has not answered: then a row is never called free. */
export function rowState(row: Opportunity, ships: readonly string[] | undefined, now: number): string {
  const old = hasOldPrice(row, now);
  if (ships?.length) return old ? "flown · old price" : "flown";
  if (old) return "old price";
  return ships === undefined ? "—" : "free";
}

/** What one purchase and one sale both move. */
export const batchOf = (row: Opportunity): number => Math.min(row.buyTradeVolume, row.sellTradeVolume);

const hasPrices = (m: Market): boolean => (m.tradeGoods?.length ?? 0) > 0;

/** Why there is no opportunity, told by the stored markets the service answered. */
export function nothingWords(system: string, markets: readonly Market[]): { head: string; text: string } {
  const priced = markets.filter(hasPrices).length;
  if (markets.length === 0) return { head: "Not stored yet", text: `No market of ${system} is stored, so there are no prices to compare.` };
  if (priced === 0)
    return {
      head: "Not stored yet",
      text: `${String(markets.length)} ${markets.length === 1 ? "market of" : "markets of"} ${system} ${markets.length === 1 ? "is" : "are"} stored, ${markets.length === 1 ? "without" : "none with"} prices.`,
    };
  if (priced === 1) return { head: "Nothing to trade", text: `Only 1 market of ${system} has stored prices. A trade needs two.` };
  return {
    head: "No trade listed",
    text: `${String(priced)} markets of ${system} have stored prices. No trade between them is listed.`,
  };
}

/** What a market says it trades: its priced goods, and the goods it lists without a price. */
const goodsOf = (m: Market): Set<string> =>
  new Set([...(m.tradeGoods ?? []), ...m.imports, ...m.exports, ...m.exchange].map((g) => g.symbol));

export function goodRows(markets: readonly Market[]): { good: string; markets: number }[] {
  const counts = new Map<string, number>();
  for (const m of markets) for (const good of goodsOf(m)) counts.set(good, (counts.get(good) ?? 0) + 1);
  return [...counts]
    .map(([good, n]) => ({ good, markets: n }))
    .sort((a, b) => b.markets - a.markets || (a.good < b.good ? -1 : 1));
}

/** One market's side of a good: it sells at what a ship pays, it buys at what a ship gets. `null`: not stored. */
export interface MarketRow {
  symbol: string;
  type: string | null;
  sellsAt: number | null;
  buysAt: number | null;
  readAt: string;
}

export function marketRows(markets: readonly Market[], good: string): MarketRow[] {
  return markets
    .filter((m) => goodsOf(m).has(good))
    .map((m) => {
      const price = m.tradeGoods?.find((g) => g.symbol === good);
      const listed = m.exports.some((g) => g.symbol === good) ? "EXPORT" : m.imports.some((g) => g.symbol === good) ? "IMPORT" : "EXCHANGE";
      return {
        symbol: m.symbol,
        type: price?.type ?? listed,
        sellsAt: price?.purchasePrice ?? null,
        buysAt: price?.sellPrice ?? null,
        readAt: m.readAt,
      };
    });
}

export function extremes(rows: readonly MarketRow[]): { cheapest: number | null; bestPaid: number | null } {
  const sells = rows.flatMap((r) => (r.sellsAt === null ? [] : [r.sellsAt]));
  const buys = rows.flatMap((r) => (r.buysAt === null ? [] : [r.buysAt]));
  return { cheapest: sells.length ? Math.min(...sells) : null, bestPaid: buys.length ? Math.max(...buys) : null };
}

/** One opportunity's identity: its good and the two markets. */
export const opportunityKey = (row: Opportunity): string => `${row.good}|${row.buyWaypointSymbol}|${row.sellWaypointSymbol}`;
