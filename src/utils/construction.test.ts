import { describe, expect, it } from "vitest";
import { markWords, percentDone, readAge, stillNeeded, type SiteRead } from "./construction";

const stored = (materials: [string, number, number][]): SiteRead => ({
  state: "stored",
  site: { isComplete: false, readAt: "2026-12-30T12:00:00.000Z", materials: materials.map(([tradeSymbol, required, fulfilled]) => ({ tradeSymbol, required, fulfilled })) },
});

describe("construction rules", () => {
  it("says how far a stored site is, in whole percent rounded down, over all materials", () => {
    expect(markWords(stored([["FAB_MATS", 4000, 1600], ["ADVANCED_CIRCUITRY", 1000, 400]]))).toBe("Under construction · 40 %");
    expect(percentDone(stored([["FAB_MATS", 1000, 999]]))).toBe(99);
  });

  it("gives no number without a stored site", () => {
    for (const state of ["loading", "failed", "unstored"] as const) {
      expect(markWords({ state })).toBe("Under construction");
      expect(stillNeeded({ state }, "FAB_MATS")).toBe(0);
    }
  });

  it("knows what a site still needs of a good, never below 0, and 0 of a good it does not list", () => {
    const site = stored([["FAB_MATS", 10, 7], ["ADVANCED_CIRCUITRY", 5, 6]]);
    expect(stillNeeded(site, "FAB_MATS")).toBe(3);
    expect(stillNeeded(site, "ADVANCED_CIRCUITRY")).toBe(0);
    expect(stillNeeded(site, "IRON_ORE")).toBe(0);
  });

  it("says the age of a read", () => {
    const at = Date.parse("2026-12-30T12:00:00.000Z");
    expect(readAge("2026-12-30T12:00:00.000Z", at + 20_000)).toBe("Read just now");
    expect(readAge("2026-12-30T12:00:00.000Z", at + 5 * 60_000)).toBe("Read 5 min ago");
    expect(readAge("2026-12-30T12:00:00.000Z", at + 3 * 3_600_000)).toBe("Read 3 h ago");
    expect(readAge("2026-12-30T12:00:00.000Z", at + 72 * 3_600_000)).toBe("Read 3 d ago");
    expect(readAge("garbage", at)).toBe("Read —");
  });
});
