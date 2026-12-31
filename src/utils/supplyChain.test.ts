import { describe, expect, it } from "vitest";
import { supplyTree, type SupplyNode } from "./supplyChain";

const goods = (made: Record<string, string[]>) => Object.entries(made).map(([symbol, madeFrom]) => ({ symbol, madeFrom }));
const lines = (nodes: SupplyNode[], depth = 0): string[] =>
  nodes.flatMap((n) => [`${"  ".repeat(depth)}${n.symbol}${n.raw ? " raw" : ""}${n.again ? " above" : ""}`, ...lines(n.inputs, depth + 1)]);

describe("supplyTree", () => {
  it("nests the inputs down to the raw goods", () => {
    expect(lines(supplyTree("FAB_MATS", goods({ FAB_MATS: ["IRON", "QUARTZ_SAND"], IRON: ["IRON_ORE"] })))).toEqual(["IRON", "  IRON_ORE raw", "QUARTZ_SAND raw"]);
  });

  it("stops at a mined or siphoned good even where the game lists an input for it", () => {
    const read = goods({ IRON: ["IRON_ORE"], IRON_ORE: ["EXPLOSIVES"], EXPLOSIVES: ["LIQUID_HYDROGEN"], LIQUID_HYDROGEN: ["MACHINERY"] });
    expect(lines(supplyTree("IRON", read))).toEqual(["IRON_ORE raw"]);
    expect(supplyTree("IRON_ORE", read)).toEqual([]);
  });

  it("shows each good's inputs once, so a circle ends", () => {
    const read = goods({ MACHINERY: ["IRON"], IRON: ["EXPLOSIVES"], EXPLOSIVES: ["MACHINERY", "IRON"] });
    expect(lines(supplyTree("MACHINERY", read))).toEqual(["IRON", "  EXPLOSIVES", "    MACHINERY above", "    IRON above"]);
  });

  it("is empty for a good nothing is made into", () => {
    expect(supplyTree("FUEL", goods({ FUEL: [] }))).toEqual([]);
  });

  it("does not call a good raw that a cut answer left out", () => {
    expect(lines(supplyTree("A", goods({ A: ["B"] })))).toEqual(["B"]);
  });
});
