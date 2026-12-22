import { describe, expect, it } from "vitest";
import { placeTags } from "./placeTags";

const wp = (type: string, traits: string[], extra: object = {}) => ({ symbol: "X1-A-C40", type, traits: traits.map((symbol) => ({ symbol })), ...extra });

describe("placeTags", () => {
  it("a market and a shipyard are tags, and a place with a market lacks nothing", () => {
    expect(placeTags(wp("PLANET", ["MARKETPLACE", "SHIPYARD"]))).toMatchObject({ has: ["Market", "Shipyard"], lacks: [] });
  });

  it("a charted asteroid with a deposit trait: Mining and the trait in words, and it lacks a market", () => {
    const tags = placeTags(wp("ASTEROID", ["COMMON_METAL_DEPOSITS"]));
    expect(tags.has).toEqual(["Mining", "Common metal"]);
    expect(tags.lacks).toEqual(["No market"]);
  });

  it("a jump gate and a faction base", () => {
    expect(placeTags(wp("JUMP_GATE", [])).has).toEqual(["Jump gate"]);
    expect(placeTags(wp("ORBITAL_STATION", ["MARKETPLACE"], { faction: { symbol: "COSMIC" } })).has).toEqual(["Market", "Faction base"]);
  });

  it("an uncharted place has no tags and lacks nothing: it says not known, never no market", () => {
    const tags = placeTags(wp("PLANET", ["UNCHARTED"]));
    expect(tags.has).toEqual([]);
    expect(tags.lacks).toEqual([]);
    expect(tags.know).toContain("not known");
  });

  it("never states a price or a deposit amount: the words come from traits and the type alone", () => {
    const all = JSON.stringify(placeTags(wp("ASTEROID", ["COMMON_METAL_DEPOSITS"])));
    expect(all).not.toMatch(/credit|cr\b|price|units of|\d/i);
  });
});
