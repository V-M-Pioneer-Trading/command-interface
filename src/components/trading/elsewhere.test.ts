import { describe, expect, it } from "vitest";
import type { Market } from "../../api/marketService";
import { elsewhereOf, whereToGo } from "./elsewhere";

const READ = "2026-12-31T10:00:00Z";
const market = (symbol: string, pay?: number, get?: number) =>
  ({
    symbol,
    readAt: READ,
    imports: [],
    exports: [],
    exchange: [{ symbol: "FOOD" }],
    ...(pay === undefined ? {} : { tradeGoods: [{ symbol: "FOOD", type: "EXCHANGE", tradeVolume: 10, purchasePrice: pay, sellPrice: get }] }),
  }) as unknown as Market;

const far: Record<string, number> = { A: 10, B: 50, C: 20 };
const distanceTo = (symbol: string) => far[symbol] ?? null;

describe("elsewhereOf", () => {
  it("lists the other markets with a price, never the excluded one, and counts the stored ones without a price", () => {
    const got = elsewhereOf([market("H", 5, 4), market("A", 7, 6), market("B")], "FOOD", "H");
    expect(got.rows.map((r) => [r.symbol, r.sellsAt, r.buysAt])).toEqual([["A", 7, 6]]);
    expect(got.unpriced).toBe(1);
    expect(got.anyPrices).toBe(true);
  });

  it("knows a system with no price at all", () => {
    expect(elsewhereOf([], "FOOD", undefined).anyPrices).toBe(false);
    expect(elsewhereOf([market("A")], "FOOD", undefined).anyPrices).toBe(false);
  });
});

describe("whereToGo", () => {
  // A: the market sells at 120 (a ship buys for that) and buys at 90. B sells at 100, buys at 80.
  const { rows } = elsewhereOf([market("A", 120, 90), market("B", 100, 80)], "FOOD", undefined);

  it("a ship sells where the market's sellPrice is highest", () => {
    expect(whereToGo("sell", rows, undefined, distanceTo)).toEqual({ here: false, row: rows[0], price: 90, distance: 10 });
  });

  it("a ship buys where the market's purchasePrice is lowest, however far", () => {
    expect(whereToGo("buy", rows, undefined, distanceTo)).toEqual({ here: false, row: rows[1], price: 100, distance: 50 });
  });

  it("says here when the price here is as good or better", () => {
    expect(whereToGo("sell", rows, 90, distanceTo)).toEqual({ here: true, price: 90 });
    expect(whereToGo("sell", rows, 89, distanceTo)).toMatchObject({ here: false, price: 90 });
    expect(whereToGo("buy", rows, 100, distanceTo)).toEqual({ here: true, price: 100 });
    expect(whereToGo("buy", rows, 101, distanceTo)).toMatchObject({ here: false, price: 100 });
  });

  it("takes the nearer of two equal prices", () => {
    const tie = elsewhereOf([market("B", 1, 9), market("C", 1, 9)], "FOOD", undefined).rows;
    expect(whereToGo("sell", tie, undefined, distanceTo)).toMatchObject({ row: { symbol: "C" }, distance: 20 });
  });

  it("names nothing when no other market has a price", () => {
    expect(whereToGo("sell", [], 5, distanceTo)).toBeNull();
  });
});
