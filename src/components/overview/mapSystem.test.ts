import { describe, expect, it } from "vitest";
import { mapSystem } from "./mapSystem";

const at = (...systems: string[]) => systems.map((systemSymbol) => ({ nav: { systemSymbol } }));
const known = (...symbols: string[]) => new Set(symbols);

describe("mapSystem", () => {
  it("is the known system with the most ships", () => {
    expect(mapSystem(at("X1-A", "X1-B", "X1-B"), known("X1-A", "X1-B"), null)).toBe("X1-B");
  });

  it("gives a tie to the first symbol, whatever the home system (no home preference)", () => {
    expect(mapSystem(at("X1-B", "X1-C", "X1-A"), known("X1-A", "X1-B", "X1-C"), "X1-C")).toBe("X1-A");
    expect(mapSystem(at("X1-C", "X1-B"), known("X1-B", "X1-C"), null)).toBe("X1-B");
  });

  it("orders symbols by code unit, the one order of the galaxy level", () => {
    expect(mapSystem(at("X1-10", "X1-9"), known("X1-9", "X1-10"), null)).toBe("X1-10");
  });

  it("skips a system with ships that is not known, to the next", () => {
    expect(mapSystem(at("X1-Z", "X1-Z", "X1-Z", "X1-A"), known("X1-A", "X1-B"), null)).toBe("X1-A");
  });

  it("is the first known system by symbol when no known system has a ship", () => {
    expect(mapSystem(at("X1-Z"), known("X1-C", "X1-B"), null)).toBe("X1-B");
    expect(mapSystem(undefined, known("X1-C", "X1-B"), null)).toBe("X1-B");
    expect(mapSystem([], known("X1-B"), "X1-HOME")).toBe("X1-B");
  });

  it("is the fallback when nothing is known, and null (the galaxy level) when that is null too", () => {
    expect(mapSystem(at("X1-A"), known(), "X1-HOME")).toBe("X1-HOME");
    expect(mapSystem(at("X1-A"), known(), null)).toBeNull();
    expect(mapSystem(undefined, known(), null)).toBeNull();
  });
});
