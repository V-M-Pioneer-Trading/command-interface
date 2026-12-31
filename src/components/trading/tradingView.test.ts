import { describe, expect, it } from "vitest";
import {
  OLD_PRICE_MS, ageWords, batchOf, extremes, flownBy, freshMarkets, goodRows, isOld, marketRows, nothingWords, rowState,
} from "./tradingView";
import type { Market, Opportunity } from "../../api/marketService";
import type { ShipTask } from "../../api/automationService";

const NOW = Date.UTC(2026, 11, 31, 12);
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

const market = (symbol: string, readMin: number, goods?: Market["tradeGoods"], listed: string[] = []): Market => ({
  symbol, readAt: ago(readMin), imports: listed.map((s) => ({ symbol: s })), exports: [], exchange: [],
  ...(goods === undefined ? {} : { tradeGoods: goods }),
});
const price = (symbol: string, purchasePrice: number, sellPrice: number, type = "EXCHANGE") => ({ symbol, type, tradeVolume: 10, purchasePrice, sellPrice });
const opp = (rest: Partial<Opportunity> = {}): Opportunity => ({
  good: "FUEL", buyWaypointSymbol: "X1-A-A1", sellWaypointSymbol: "X1-A-B2", purchasePrice: 10, sellPrice: 15, difference: 5,
  buyTradeVolume: 60, sellTradeVolume: 20, buyReadAt: ago(4), sellReadAt: ago(11), ...rest,
});
const task = (rest: Record<string, unknown>) => ({ shipSymbol: "S-1", taskKind: "trade", tradeSymbol: "FUEL", marketWaypoint: "X1-A-A1", destinationWaypoint: "X1-A-B2", ...rest }) as unknown as ShipTask;

describe("price age", () => {
  it("is old past 30 minutes, not at 30", () => {
    expect(OLD_PRICE_MS).toBe(30 * 60_000);
    expect(isOld(ago(30), NOW)).toBe(false);
    expect(isOld(ago(31), NOW)).toBe(true);
  });
  it("says the age the read gave", () => {
    expect([ageWords(ago(0), NOW), ageWords(ago(4), NOW), ageWords(ago(119), NOW), ageWords(ago(180), NOW), ageWords(ago(3 * 24 * 60), NOW)])
      .toEqual(["under 1 min", "4 min", "119 min", "3 h", "3 d"]);
    expect(ageWords(ago(-5), NOW)).toBe("under 1 min");
  });
  it("counts the markets read in the last 30 minutes", () => {
    expect(freshMarkets([market("A", 5), market("B", 40)], NOW)).toBe(1);
  });
});

describe("rows", () => {
  it("is flown when a task names the good and both markets", () => {
    expect(flownBy(opp(), [task({})])).toEqual(["S-1"]);
    expect(flownBy(opp(), [task({ destinationWaypoint: "X1-A-C3" })])).toEqual([]);
    expect(flownBy(opp(), [task({ tradeSymbol: "IRON" })])).toEqual([]);
    // A contract that buys at the one and delivers to the other sells nothing.
    expect(flownBy(opp(), [task({ taskKind: "contract" })])).toEqual([]);
  });
  it("says flown, old price, free, and nothing it was not told", () => {
    expect(rowState(opp(), [], NOW)).toBe("free");
    expect(rowState(opp({ sellReadAt: ago(41) }), [], NOW)).toBe("old price");
    expect(rowState(opp(), ["S-1"], NOW)).toBe("flown");
    expect(rowState(opp({ buyReadAt: ago(41) }), ["S-1"], NOW)).toBe("flown · old price");
    expect(rowState(opp(), undefined, NOW)).toBe("—");
    expect(rowState(opp({ sellReadAt: ago(41) }), undefined, NOW)).toBe("old price");
  });
  it("takes the smaller trade volume as the batch", () => {
    expect(batchOf(opp())).toBe(20);
  });
});

describe("why the list is empty", () => {
  it("tells no market stored from markets without prices from nothing worth trading", () => {
    expect(nothingWords("X1-A", [])).toEqual({ head: "Not stored yet", text: "No market of X1-A is stored, so there are no prices to compare." });
    expect(nothingWords("X1-A", [market("A", 1), market("B", 1, [])])).toEqual({ head: "Not stored yet", text: "2 markets of X1-A are stored, none with prices." });
    expect(nothingWords("X1-A", [market("A", 1, [price("FUEL", 9, 8)])])).toEqual({ head: "Nothing to trade", text: "Only 1 market of X1-A has stored prices. A trade needs two." });
    expect(nothingWords("X1-A", [market("A", 1, [price("FUEL", 9, 8)]), market("B", 1, [price("FUEL", 9, 8)])]))
      .toEqual({ head: "Nothing worth trading", text: "2 markets of X1-A have stored prices. No good bought at one sells for more at another." });
  });
});

describe("prices", () => {
  const markets = [
    market("X1-A-A1", 4, [price("FUEL", 72, 60), price("IRON", 40, 30)]),
    market("X1-A-B2", 41, [price("FUEL", 68, 75)]),
    market("X1-A-C3", 9, undefined, ["FUEL"]),
  ];
  it("lists the goods with the markets that trade them, most first", () => {
    expect(goodRows(markets)).toEqual([{ good: "FUEL", markets: 3 }, { good: "IRON", markets: 1 }]);
  });
  it("gives one row per market and marks the best of each column", () => {
    const rows = marketRows(markets, "FUEL");
    expect(rows.map((r) => [r.symbol, r.sellsAt, r.buysAt])).toEqual([["X1-A-A1", 72, 60], ["X1-A-B2", 68, 75], ["X1-A-C3", null, null]]);
    expect(extremes(rows)).toEqual({ cheapest: 68, bestPaid: 75 });
    expect(extremes(marketRows(markets, "NONE"))).toEqual({ cheapest: null, bestPaid: null });
  });
});
