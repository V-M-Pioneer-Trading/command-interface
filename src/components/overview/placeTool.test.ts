import { describe, expect, it } from "vitest";
import { NotStoredError } from "../../api/client";
import type { Market } from "../../api/marketService";
import type { Ship } from "../../api/agentService";
import { elsewhereWords, goodsOf, marketKnown, marketWords, priceWords, shipsWithGood, toolRows } from "./placeTool";

const market = (m: object) => ({ imports: [], exports: [], exchange: [], ...m }) as unknown as Market;

describe("marketKnown and marketWords", () => {
  it("says prices were not read when nothing is cached or the read failed otherwise", () => {
    expect(marketWords(marketKnown({}))).toBe("Prices not read yet");
    expect(marketWords(marketKnown({ error: new Error("boom") }))).toBe("Prices not read yet");
  });
  it("says no stored prices for a miss (401)", () => {
    expect(marketWords(marketKnown({ error: new NotStoredError(401) }))).toBe("No stored prices");
  });
  it("counts the priced goods, and says no prices for a market that lists goods only", () => {
    expect(marketWords(marketKnown({ data: market({ tradeGoods: [{ symbol: "A", purchasePrice: 1, sellPrice: 1 }, { symbol: "B", purchasePrice: 1, sellPrice: 1 }] }) }))).toBe("2 goods · stored prices");
    expect(marketWords(marketKnown({ data: market({ imports: [{ symbol: "A" }], exports: [{ symbol: "A" }, { symbol: "B" }] }) }))).toBe("2 goods · no prices");
  });
});

describe("toolRows", () => {
  const unread = { state: "unread" } as const;
  it("keeps all three rows, enabled when the place has the tool", () => {
    const rows = toolRows(["MARKETPLACE", "SHIPYARD"], unread);
    expect(rows.map((r) => [r.tool, r.dim])).toEqual([["map", undefined], ["market", undefined], ["shipyard", undefined]]);
  });
  it("dims the missing tool with its reason", () => {
    const rows = toolRows([], unread);
    expect(rows[1]).toMatchObject({ dim: "No market here", subtitle: "No market here" });
    expect(rows[2]).toMatchObject({ dim: "No shipyard here" });
  });
  it("says not charted, never no market, for an uncharted place", () => {
    const rows = toolRows(["UNCHARTED"], unread);
    expect(rows[1]?.dim).toBe("Not charted: not known");
    expect(rows[2]?.dim).toBe("Not charted: not known");
    expect(rows[0]?.dim).toBeUndefined();
  });
});

describe("goods and prices", () => {
  it("lists priced goods with both prices", () => {
    expect(goodsOf(market({ tradeGoods: [{ symbol: "FOOD", purchasePrice: 5, sellPrice: 4 }] }))).toEqual([{ symbol: "FOOD", pay: 5, get: 4 }]);
  });
  it("lists unpriced goods with no price, and the card never states one", () => {
    const g = goodsOf(market({ tradeGoods: [], imports: [{ symbol: "FOOD" }], exchange: [{ symbol: "FOOD" }] })).at(0);
    if (g === undefined) throw new Error("no good");
    expect(g).toEqual({ symbol: "FOOD", pay: undefined, get: undefined });
    expect(priceWords(g)).toEqual({ pay: "Sells at not read", get: "Buys at not read" });
    expect(elsewhereWords("X1-A-B2", g)).toEqual([]);
  });
  it("words another market's prices", () => {
    expect(elsewhereWords("X1-A-B2", { symbol: "FOOD", pay: 120, get: 100 })).toEqual(["X1-A-B2 sells at 120 · buys at 100"]);
    expect(elsewhereWords("X1-A-B2", undefined)).toEqual([]);
  });
});

describe("shipsWithGood", () => {
  const ship = (symbol: string, status: string, at: string, inv: { symbol: string; units: number }[]) =>
    ({ symbol, nav: { status, waypointSymbol: at }, cargo: { inventory: inv } }) as unknown as Ship;
  it("takes only ships docked here with the good aboard", () => {
    const ships = [
      ship("S-1", "DOCKED", "P", [{ symbol: "FOOD", units: 2 }]),
      ship("S-2", "IN_ORBIT", "P", [{ symbol: "FOOD", units: 2 }]),
      ship("S-3", "DOCKED", "Q", [{ symbol: "FOOD", units: 2 }]),
      ship("S-4", "DOCKED", "P", [{ symbol: "ORE", units: 2 }]),
      ship("S-5", "DOCKED", "P", [{ symbol: "FOOD", units: 0 }]),
    ];
    expect(shipsWithGood(ships, "P", "FOOD").map((s) => s.symbol)).toEqual(["S-1"]);
  });
});
