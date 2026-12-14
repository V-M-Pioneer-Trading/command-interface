import { describe, expect, it } from "vitest";
import { systemRows } from "./systemRows";

const sys = (symbol: string, over: Record<string, unknown> = {}) => ({ symbol, charted: true, x: 1, y: 2, type: "RED_STAR", ...over });
const at = (...systems: string[]) => systems.map((systemSymbol) => ({ nav: { systemSymbol } }));

describe("systemRows", () => {
  it("sorts by symbol, numbers as numbers, whatever the input order", () => {
    const rows = systemRows([sys("X1-10"), sys("X1-9"), sys("X1-A")], [], null);
    expect(rows.map((r) => r.symbol)).toEqual(["X1-9", "X1-10", "X1-A"]);
    expect(systemRows([sys("X1-A"), sys("X1-9"), sys("X1-10")], [], null)).toEqual(rows);
  });

  it("counts ships per system and marks the home system", () => {
    const rows = systemRows([sys("X1-A"), sys("X1-B")], at("X1-B", "X1-B", "X1-A"), "X1-B");
    expect(rows).toMatchObject([
      { symbol: "X1-A", ships: 1, home: false, openable: true, note: null },
      { symbol: "X1-B", ships: 2, home: true, openable: true, note: null },
    ]);
  });

  it("disables a system that is not charted, says so, and shows no ships for it", () => {
    const [row] = systemRows([sys("X1-A", { charted: false })], at("X1-A"), null);
    expect(row).toMatchObject({ openable: false, ships: 0, note: "not charted yet" });
  });

  it("keeps a charted system with a null position openable and says its position is not read yet", () => {
    for (const over of [{ x: null }, { y: undefined }, { type: null }, { x: Number.NaN }, { y: Number.POSITIVE_INFINITY }]) {
      expect(systemRows([sys("X1-A", over)], [], null)[0]).toMatchObject({ openable: true, note: "position not read yet" });
    }
  });

  it("says not charted before position for a system that is neither", () => {
    expect(systemRows([sys("X1-A", { charted: false, x: null })], [], null)[0]?.note).toBe("not charted yet");
  });
});
