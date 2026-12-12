import { describe, expect, it } from "vitest";
import { mapSystem } from "./mapSystem";

const at = (...systems: string[]) => systems.map((systemSymbol) => ({ nav: { systemSymbol } }));

describe("mapSystem", () => {
  it("is the system with the most ships, not the home system", () => {
    expect(mapSystem(at("X1-A", "X1-B", "X1-B"), "X1-A")).toBe("X1-B");
  });

  it("gives a tie to the home system, then to symbol order", () => {
    expect(mapSystem(at("X1-B", "X1-C", "X1-A"), "X1-C")).toBe("X1-C");
    expect(mapSystem(at("X1-C", "X1-B"), "X1-A")).toBe("X1-B");
    expect(mapSystem(at("X1-C", "X1-B"), null)).toBe("X1-B");
  });

  it("is the home system when there are no ships to count, and null when that is unknown too", () => {
    expect(mapSystem(undefined, "X1-A")).toBe("X1-A");
    expect(mapSystem([], "X1-A")).toBe("X1-A");
    expect(mapSystem(undefined, null)).toBeNull();
  });

  it("counts ships in a system even when the home system is unknown", () => {
    expect(mapSystem(at("X1-Z"), null)).toBe("X1-Z");
  });
});
