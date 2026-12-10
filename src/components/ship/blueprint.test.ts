import { describe, expect, it } from "vitest";
import { blueprint, type BlueprintModule, type BlueprintParts, type BlueprintPart } from "./blueprint";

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
