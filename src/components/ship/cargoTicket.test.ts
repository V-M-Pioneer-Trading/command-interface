import { describe, expect, it } from "vitest";
import type { Contract, Ship } from "../../api/agentService";
import type { Market } from "../../api/navigationService";
import { offersFor, quoteFor, type OffersInput, type QuoteInput } from "./cargoTicket";

const WP = "X1-A-A1";
const ship = (status: "DOCKED" | "IN_ORBIT" | "IN_TRANSIT" = "DOCKED", units = 5, capacity = 40): Ship =>
  ({
    symbol: "S-1",
    nav: { status, waypointSymbol: WP },
    cargo: { units, capacity, inventory: units > 0 ? [{ symbol: "ORE", units }] : [] },
  }) as unknown as Ship;
const market = (tradeVolume?: number): Market =>
  ({ tradeGoods: [{ symbol: "ORE", purchasePrice: 10, sellPrice: 5, ...(tradeVolume === undefined ? {} : { tradeVolume }) }] }) as unknown as Market;
const contract = { id: "c-1", terms: { deliver: [{ tradeSymbol: "ORE", destinationSymbol: WP, unitsRequired: 9, unitsFulfilled: 1 }] } } as unknown as Contract;
const other = { symbol: "S-2" } as unknown as Ship;

const offers = (over: Partial<OffersInput> = {}) =>
  offersFor({ good: "ORE", ship: ship(), hasMarketplace: true, market: market(), running: [contract], otherShips: [other], blocked: null, ...over });
const actions = (over: Partial<OffersInput> = {}) => Object.fromEntries(offers(over).offers.map((o) => [o.action, o.reason ?? "ok"]));

describe("cargoTicket offers", () => {
  it("docked at a market with a hold good: every action, Sell preselected", () => {
    expect(actions()).toEqual({ sell: "ok", buy: "ok", deliver: "ok", transfer: "ok", jettison: "ok" });
    expect(offers().preselected).toBe("sell");
  });

  it("a market-only good offers Buy and nothing else", () => {
    const o = offers({ good: "FUEL", market: { tradeGoods: [{ symbol: "FUEL", purchasePrice: 3, sellPrice: 1 }] } as unknown as Market });
    expect(o.offers.map((x) => x.action)).toEqual(["buy"]);
    expect(o.preselected).toBe("buy");
  });

  it("in orbit: no Sell, Buy or Deliver; Transfer and Jettison stay", () => {
    expect(Object.keys(actions({ ship: ship("IN_ORBIT"), market: undefined }))).toEqual(["transfer", "jettison"]);
  });

  it("under way: only Jettison", () => {
    const o = offers({ ship: ship("IN_TRANSIT"), market: undefined });
    expect(o.offers.map((x) => x.action)).toEqual(["jettison"]);
    expect(o.preselected).toBeNull();
  });

  it("Jettison is never preselected, even when every other offered action is disabled", () => {
    const o = offers({ ship: ship("IN_ORBIT"), market: undefined });
    expect(o.offers.map((x) => x.action)).toEqual(["transfer", "jettison"]);
    expect(o.preselected).toBe("transfer");
    expect(offers({ blocked: "x" }).preselected).not.toBe("jettison");
  });

  it("docked with no market: Deliver, Transfer, Jettison, no Sell", () => {
    expect(Object.keys(actions({ hasMarketplace: false, market: undefined }))).toEqual(["deliver", "transfer", "jettison"]);
  });

  it("an unanswered waypoint list keeps Sell, disabled with its reason, never 'not traded here'", () => {
    const pending = offers({ hasMarketplace: "pending", market: undefined });
    expect(pending.offers.find((o) => o.action === "sell")?.reason).toBe("Checking whether this waypoint has a market");
    expect(pending.notTradedHere).toBe(false);
    expect(offers({ hasMarketplace: "failed", market: undefined }).offers.find((o) => o.action === "sell")?.reason).toBe(
      "Could not check whether this waypoint has a market",
    );
  });

  it("an unanswered market read keeps Sell, and a stored copy without prices is not 'not traded here'", () => {
    expect(offers({ market: undefined }).offers.map((o) => o.action)).toContain("sell");
    const noPrices = offers({ market: {} as Market });
    expect(noPrices.notTradedHere).toBe(false);
    expect(noPrices.offers.map((o) => o.action)).toContain("sell");
  });

  it("a hold good the answered market does not trade: no Buy, no Sell, says so", () => {
    const o = offers({ market: { tradeGoods: [{ symbol: "FUEL", purchasePrice: 3, sellPrice: 1 }] } as unknown as Market });
    expect(o.notTradedHere).toBe(true);
    expect(o.offers.map((x) => x.action)).toEqual(["deliver", "transfer", "jettison"]);
  });

  it("Deliver and Transfer say why they cannot be chosen; a block leads everywhere", () => {
    const a = actions({ running: [], otherShips: [] });
    expect(a.deliver).toBe("No contract needs this cargo delivered here");
    expect(a.transfer).toBe("No other ship at this waypoint");
    expect(Object.values(actions({ blocked: "Log in to do this" }))).toEqual(Array(5).fill("Log in to do this"));
  });

  it("a contract that wants the good elsewhere or has it complete is not deliverable", () => {
    const elsewhere = { id: "c-2", terms: { deliver: [{ tradeSymbol: "ORE", destinationSymbol: "X1-A-B2", unitsRequired: 9, unitsFulfilled: 0 }] } } as unknown as Contract;
    const done = { id: "c-3", terms: { deliver: [{ tradeSymbol: "ORE", destinationSymbol: WP, unitsRequired: 9, unitsFulfilled: 9 }] } } as unknown as Contract;
    expect(offers({ running: [elsewhere, done] }).deliverable).toEqual([]);
    expect(offers().deliverable).toEqual([contract]);
  });

  it("the first enabled action is preselected, else the first offered", () => {
    expect(offers({ hasMarketplace: "pending", market: undefined }).preselected).toBe("deliver");
    expect(offers({ blocked: "x" }).preselected).toBe("sell");
  });
});

const tradeGood = (tradeVolume?: number) => market(tradeVolume).tradeGoods?.[0];
const quote = (over: Partial<QuoteInput> = {}) =>
  quoteFor({ action: "buy", amount: 1, ship: ship("DOCKED", 5, 40), tradeGood: tradeGood(), credits: 1000, aboard: 5, blocked: null, contractPicked: true, shipPicked: true, ...over });

describe("cargoTicket Max", () => {
  it.each([
    ["free hold binds", { credits: 100000 }, 35],
    ["credits bind", { credits: 95 }, 9],
    ["per-trade limit binds", { credits: 100000, tradeGood: tradeGood(12) }, 12],
    ["unknown credits set no bound", { credits: undefined }, 35],
    ["a missing per-trade limit sets no bound", { credits: 100000 }, 35],
    ["a full hold", { ship: ship("DOCKED", 40, 40) }, 0],
    ["a price of 0 never divides", { tradeGood: { symbol: "ORE", purchasePrice: 0, sellPrice: 0 } as never, credits: 0 }, 35],
  ] as const)("buy: %s", (_n, over, max) => {
    expect(quote(over as Partial<QuoteInput>).max).toBe(max);
  });

  it.each([
    ["the units aboard", { action: "sell" as const }, 5],
    ["the per-trade limit", { action: "sell" as const, tradeGood: tradeGood(3) }, 3],
    ["deliver: the units aboard", { action: "deliver" as const, tradeGood: tradeGood(3) }, 5],
    ["transfer: the units aboard", { action: "transfer" as const }, 5],
    ["jettison: the units aboard", { action: "jettison" as const }, 5],
  ])("%s", (_n, over, max) => {
    expect(quote(over).max).toBe(max);
  });
});

describe("cargoTicket quote", () => {
  it("prices, total, credits and hold after", () => {
    const buy = quote({ amount: 4 });
    expect([buy.price, buy.total, buy.creditsAfter, buy.holdAfter]).toEqual([10, 40, 960, 9]);
    const sell = quote({ action: "sell", amount: 3 });
    expect([sell.price, sell.total, sell.creditsAfter, sell.holdAfter]).toEqual([5, 15, 1015, 2]);
    expect(quote({ action: "jettison", amount: 2 })).toMatchObject({ price: undefined, total: undefined, creditsAfter: undefined, holdAfter: 3 });
  });

  it("no stated price or unknown credits leave the figures unknown, never 0", () => {
    expect(quote({ action: "sell", tradeGood: undefined })).toMatchObject({ price: undefined, total: undefined });
    expect(quote({ credits: undefined, amount: 2 }).creditsAfter).toBeUndefined();
  });

  it("the reason order: blocked, whole units, over Max (credits, hold, per trade), then picks", () => {
    expect(quote({ blocked: "Log in to do this", amount: 0 }).reason).toBe("Log in to do this");
    expect(quote({ amount: 0 }).reason).toBe("Enter at least 1 unit");
    expect(quote({ amount: 1.5 }).reason).toBe("Enter a whole number of units");
    expect(quote({ amount: 200 }).reason).toBe("Not enough credits");
    expect(quote({ amount: 36, credits: 100000 }).reason).toBe("Only 35 free in the hold");
    expect(quote({ amount: 20, credits: 100000, tradeGood: tradeGood(12) }).reason).toBe("At most 12 per trade");
    // Credits are named before the hold when both are over.
    expect(quote({ amount: 500 }).reason).toBe("Not enough credits");
    expect(quote({ amount: 1 }).reason).toBeUndefined();
    expect(quote({ amount: 35, credits: 350 }).reason).toBeUndefined();
  });

  it("sell, deliver, transfer, jettison: over the hold, then per trade (sell only); deliver and transfer need their pick", () => {
    expect(quote({ action: "sell", amount: 9 }).reason).toBe("Only 5 in the hold");
    expect(quote({ action: "sell", amount: 4, tradeGood: tradeGood(3) }).reason).toBe("At most 3 per trade");
    expect(quote({ action: "deliver", amount: 4, tradeGood: tradeGood(3) }).reason).toBeUndefined();
    expect(quote({ action: "jettison", amount: 6 }).reason).toBe("Only 5 in the hold");
    expect(quote({ action: "deliver", contractPicked: false }).reason).toBe("Select a contract");
    expect(quote({ action: "transfer", shipPicked: false }).reason).toBe("Select a ship");
    expect(quote({ action: "deliver", amount: 9, contractPicked: false }).reason).toBe("Only 5 in the hold");
  });
});
