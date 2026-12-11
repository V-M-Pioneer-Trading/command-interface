import { describe, expect, it } from "vitest";
import { bayLayout, blueprint, type BlueprintModule, type BlueprintParts, type BlueprintPart } from "./blueprint";

const part = (symbol: string): BlueprintPart => ({ symbol, name: `${symbol} name`, description: `${symbol} text` });
const mod = (symbol: string, slots: number): BlueprintModule => ({ ...part(symbol), requirements: { slots } });
const ship = (over: Partial<BlueprintParts> = {}): BlueprintParts => ({
  frame: { moduleSlots: 4, mountingPoints: 2 },
  reactor: part("REACTOR"),
  engine: part("ENGINE"),
  modules: [],
  mounts: [],
  ...over,
});

const shape = (b: ReturnType<typeof blueprint>) => b.cells.map((c) => (c.kind === "free" ? "free" : `${c.part.symbol}x${String(c.span)}`));

describe("blueprint", () => {
  it("covers as many cells as a module's slots, then draws free cells", () => {
    const b = blueprint(ship({ modules: [mod("CARGO", 2), mod("CREW", 1)] }));
    expect(shape(b)).toEqual(["CARGOx2", "CREWx1", "free"]);
    expect(b.used).toBe(3);
    expect(b.total).toBe(4);
  });

  it("a full ship has no free cell", () => {
    const b = blueprint(ship({ modules: [mod("A", 2), mod("B", 2)] }));
    expect(shape(b)).toEqual(["Ax2", "Bx2"]);
    expect(b.used).toBe(4);
  });

  it("null modules and mounts are empty lists, every slot and point free", () => {
    const b = blueprint(ship({ modules: null, mounts: null }));
    expect(shape(b)).toEqual(["free", "free", "free", "free"]);
    expect(b.used).toBe(0);
    expect(b.mounts).toEqual([null, null]);
  });

  it("an over-full ship clips at the frame's slots; the header keeps the real used/total", () => {
    const b = blueprint(ship({ modules: [mod("A", 3), mod("B", 2), mod("C", 1)] }));
    expect(shape(b)).toEqual(["Ax3", "Bx1"]);
    expect(b.used).toBe(6);
    expect(b.total).toBe(4);
  });

  it("a 0-slot module still takes one cell, in the header and in the grid", () => {
    const b = blueprint(ship({ modules: [mod("Z", 0)] }));
    expect(shape(b)).toEqual(["Zx1", "free", "free", "free"]);
    expect(b.used).toBe(1);
  });

  it("the cells always add up to the frame's slots", () => {
    for (const modules of [[], [mod("A", 2)], [mod("A", 5)], [mod("A", 1), mod("B", 1), mod("C", 1), mod("D", 1)]]) {
      const b = blueprint(ship({ modules }));
      const width = b.cells.reduce((sum, c) => sum + (c.kind === "free" ? 1 : c.span), 0);
      expect(width).toBe(4);
    }
  });

  it("one mount per mounting point; points without one are null, extra mounts are dropped", () => {
    const b = blueprint(ship({ mounts: [part("M1")] }));
    expect(b.mounts.map((m) => m?.symbol ?? null)).toEqual(["M1", null]);
    const over = blueprint(ship({ mounts: [part("M1"), part("M2"), part("M3")] }));
    expect(over.mounts.map((m) => m?.symbol)).toEqual(["M1", "M2"]);
  });

  it("carries the reactor and the engine", () => {
    const b = blueprint(ship());
    expect([b.reactor.symbol, b.engine.symbol]).toEqual(["REACTOR", "ENGINE"]);
  });
});

describe("bayLayout", () => {
  /** Each piece as `<cell label>@<column>:<row>x<rows>`, where the label is the module's symbol or `free`. */
  const pieces = (b: ReturnType<typeof blueprint>) =>
    bayLayout(b).pieces.map((p) => {
      const cell = b.cells[p.cell];
      const label = cell?.kind === "module" ? cell.part.symbol : "free";
      return `${label}@${String(p.column)}:${String(p.row)}x${String(p.rows)}`;
    });
  const slots = (moduleSlots: number, modules: BlueprintModule[] = []) =>
    blueprint(ship({ frame: { moduleSlots, mountingPoints: 0 }, modules }));

  it("an 8-slot bay is two columns of 4; a 2-slot module runs down one column, then the free cells", () => {
    const b = slots(8, [mod("A", 2), mod("B", 1), mod("C", 1)]);
    expect(bayLayout(b).rows).toEqual([4, 4]);
    expect(pieces(b)).toEqual(["A@0:0x2", "B@0:2x1", "C@0:3x1", "free@1:0x1", "free@1:1x1", "free@1:2x1", "free@1:3x1"]);
  });

  it("a module that fits no single column is drawn in the free cells and still counts once", () => {
    const b = slots(8, [mod("A", 3), mod("B", 3), mod("C", 2)]);
    expect(pieces(b)).toEqual(["A@0:0x3", "C@0:3x1", "B@1:0x3", "C@1:3x1"]);
    expect(b.used).toBe(8);
    expect(b.cells.filter((c) => c.kind === "module" && c.part.symbol === "C")).toHaveLength(1);
  });

  it("an odd bay gives the left column the extra row", () => {
    expect(bayLayout(slots(3)).rows).toEqual([2, 1]);
    expect(pieces(slots(3))).toEqual(["free@0:0x1", "free@0:1x1", "free@1:0x1"]);
    expect(bayLayout(slots(9)).rows).toEqual([5, 4]);
    expect(pieces(slots(9, [mod("A", 5), mod("B", 4)]))).toEqual(["A@0:0x5", "B@1:0x4"]);
  });

  it("a 0-slot frame has an empty bay; a 1-slot frame has one cell", () => {
    expect(bayLayout(slots(0))).toEqual({ rows: [0, 0], pieces: [] });
    expect(pieces(slots(1, [mod("A", 1)]))).toEqual(["A@0:0x1"]);
  });

  it("every bay cell is covered exactly once, an over-full ship included", () => {
    for (const b of [slots(7, [mod("A", 3), mod("B", 3), mod("C", 1)]), slots(4, [mod("A", 3), mod("B", 2)]), slots(5, [mod("A", 2), mod("B", 2)])]) {
      const { rows, pieces: placed } = bayLayout(b);
      const seen = placed.flatMap((p) => Array.from({ length: p.rows }, (_, k) => `${String(p.column)}:${String(p.row + k)}`));
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toHaveLength(rows[0] + rows[1]);
      expect(seen.every((s) => { const [c = 0, r = 0] = s.split(":").map(Number); return r < rows[c === 0 ? 0 : 1]; })).toBe(true);
    }
  });
});
