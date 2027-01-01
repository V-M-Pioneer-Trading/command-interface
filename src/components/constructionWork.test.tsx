import { describe, expect, it } from "vitest";
import type { ShipTask } from "../api/automationService";
import { kindOf, phaseOf, WORK_KINDS } from "./fleet/fleetView";
import { shipsByRow, type RouteRow, rowKey } from "./fleet/routesView";
import { PIN_KINDS } from "./fleet/replanRules";
import { endWords } from "./autopilot/assignWords";
import { anomalySentence, anomalyTitle } from "./autopilot/anomalyWording";
import { eventSummary } from "./autopilot/eventLine";
import { eventGroupOf } from "./autopilot/eventGroups";

// meta#590: construction as a kind of work, everywhere the kind or the event type is switched over.

const task = (phase: string, over: Partial<ShipTask> = {}) =>
  ({
    shipSymbol: "S-1", taskKind: "construction", phase, manual: false, contractId: null, asteroidWaypoint: "X1-A-I1",
    marketWaypoint: "X1-A-M1", destinationWaypoint: "X1-A-I1", tradeSymbol: "IRON_ORE", ...over,
  }) as ShipTask;

describe("construction as a kind of work", () => {
  it("has a kind of its own, and no pin", () => {
    expect(kindOf(task("CONSTRUCTION_BUY"))).toBe("construction");
    expect(WORK_KINDS.find((k) => k.value === "construction")?.label).toBe("Construction");
    expect(PIN_KINDS).not.toContain("construction");
  });

  it.each([
    ["CONSTRUCTION_TRAVEL_TO_MARKET", "going to buy"],
    ["CONSTRUCTION_BUY", "buying"],
    ["CONSTRUCTION_TRAVEL_TO_SITE", "going to the site"],
    ["CONSTRUCTION_SUPPLY", "supplying"],
  ])("words the phase %s", (phase, words) => {
    expect(phaseOf(task(phase))).toBe(words);
  });

  it("sits on its route", () => {
    const row = { row: "route", kind: "construction", from: "X1-A-M1", to: "X1-A-I1", good: "IRON_ORE" } as RouteRow;
    expect(shipsByRow([row], [task("CONSTRUCTION_BUY")]).get(rowKey(row))).toEqual([{ symbol: "S-1", noMarket: false }]);
  });

  it("warns that a failed cycle may have bought", () => {
    expect(endWords("failed", "construction")).toBe(endWords("failed", "contract"));
    expect(endWords(null, "construction")).toBe(endWords(null, "contract"));
  });

  const leftover = { shipSymbol: "S-1", waypoint: "X1-A-I1", tradeSymbol: "IRON_ORE", units: 40, reason: "refused" };

  it("says what lies aboard and what to do with it", () => {
    expect(anomalyTitle("construction_leftover")).toBe("Material left aboard");
    expect(anomalySentence("construction_leftover", leftover)).toBe(
      "S-1 left the construction site X1-A-I1 with 40 IRON_ORE aboard: the site did not take it. It is in manual control: sell, jettison or keep the goods, then give the ship back.",
    );
    expect(anomalySentence("construction_leftover", { ...leftover, reason: "new-reason" })).toContain("40 IRON_ORE aboard. It is in manual control");
    expect(anomalySentence("construction_leftover", { shipSymbol: "S-1" })).toBeNull();
  });

  const supply = { shipSymbol: "S-1", tradeSymbol: "IRON_ORE", action: "supply", units: 40, unitPrice: null };

  it("words a supply whose outcome is unclear", () => {
    expect(anomalySentence("trade_unclear", supply)).toBe(
      "At the time limit it was still unknown whether the supply of 40 IRON_ORE by S-1 happened. Check the ship; if you hold it, hand it back.",
    );
  });

  it.each([
    ["trade_unclear_limit", supply, "S-1: still unknown whether the supply of 40 IRON_ORE happened"],
    ["trade_unclear_settled", { ...supply, happened: true }, "S-1: the supply of 40 IRON_ORE did happen"],
    ["trade_unclear_settled", { ...supply, units: 0, happened: false }, "S-1: the supply of IRON_ORE did not happen"],
  ])("words %s of a supply", (type, detail, sentence) => {
    expect(eventSummary({ type, detail })).toBe(sentence);
  });

  const d = { shipSymbol: "S-1", waypoint: "X1-A-I1", tradeSymbol: "IRON_ORE", units: 40 };

  it.each([
    ["construction_assigned", { ...d, market: "X1-A-M1" }, "S-1 set to bring 40 IRON_ORE from X1-A-M1 to X1-A-I1", "ships"],
    ["construction_assigned", { ...d, market: null }, "S-1 set to bring the 40 IRON_ORE aboard to X1-A-I1", "ships"],
    ["construction_purchase", { ...d, waypoint: "X1-A-M1", totalPrice: 500 }, "S-1 bought 40 IRON_ORE at X1-A-M1 for the construction site (500 credits)", "ships"],
    ["construction_purchase_skipped", { shipSymbol: "S-1", reason: "refused" }, "S-1 buys no more for the construction site: the market refused the next purchase", "ships"],
    ["construction_purchase_skipped", { shipSymbol: "S-1", reason: "nothing-to-bring" }, "S-1 buys no more for the construction site: no further purchase was possible for it", "ships"],
    ["construction_released", { shipSymbol: "S-1", waypoint: "X1-A-I1", reason: "nothing-to-bring" }, "S-1 left the construction site X1-A-I1: no further purchase was possible for it", "ships"],
    ["construction_released", { shipSymbol: "S-1", waypoint: "X1-A-I1", reason: "refused" }, "S-1 left the construction site X1-A-I1: the site did not take it", "ships"],
    ["construction_purchase_skipped", { shipSymbol: "S-1", reason: "reserve-floor" }, "S-1 buys no more for the construction site: the money above the reserve buys no batch", "ships"],
    ["construction_supplied", { ...d, fulfilled: 40, required: 100 }, "S-1 supplied 40 IRON_ORE to X1-A-I1 (40 of 100 there)", "ships"],
    ["construction_supplied", d, "S-1 supplied 40 IRON_ORE to X1-A-I1", "ships"],
    ["construction_supply_refused", d, "The site X1-A-I1 did not take IRON_ORE from S-1", "problems"],
    ["construction_released", { shipSymbol: "S-1", waypoint: "X1-A-I1", reason: "site-complete" }, "S-1 left the construction site X1-A-I1: the site is finished", "ships"],
    ["construction_leftover", leftover, "S-1 left the construction site X1-A-I1 with 40 IRON_ORE aboard: the site did not take it; sell, jettison or keep it, then give the ship back", "problems"],
    ["construction_cycle_done", d, "S-1 finished a construction cycle at X1-A-I1 (IRON_ORE)", "ships"],
    ["construction_ships_changed", { systemSymbol: "X1-A", from: 0, to: 2, actor: "user_1" }, "Ships set on the construction site of X1-A: 0 → 2", "ships"],
    ["construction_ships_changed", { systemSymbol: "X1-A", from: 2, to: 0, actor: null, reason: "universe_reset" }, "Ships set on the construction site of X1-A: 2 → 0 (universe reset)", "ships"],
    ["ship_manual_control_taken", { shipSymbol: "S-1", actor: "system:autopilot", reason: "construction_leftover" }, "S-1 handed to you: material from a construction site is left aboard", "ships"],
  ])("words %s", (type, detail, sentence, group) => {
    expect(eventSummary({ type, detail })).toBe(sentence);
    expect(eventGroupOf(type)).toBe(group);
  });
});
