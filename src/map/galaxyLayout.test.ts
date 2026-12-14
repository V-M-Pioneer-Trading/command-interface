import { describe, expect, it } from "vitest";
import { buildGalaxyLayout, type GalaxySystem } from "./galaxyLayout";

const frame = { width: 800, height: 400, padding: 40 };
const sys = (symbol: string, x: number | null | undefined, y: number | null | undefined, over: Partial<GalaxySystem> = {}): GalaxySystem => ({
  symbol,
  x,
  y,
  type: "ORANGE_STAR",
  charted: true,
  connections: [],
  ...over,
});

/** A fixed shuffle: no randomness in a test. */
const shuffled = <T>(items: readonly T[], seed: number): T[] => {
  const out = [...items];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};

describe("buildGalaxyLayout", () => {
  it("draws one system as one point, centred, with no gate and no NaN", () => {
    const layout = buildGalaxyLayout([sys("X1-A", 120, -40)], frame, "X1-A");
    expect(layout.nodes).toHaveLength(1);
    expect(layout.nodes[0]).toMatchObject({ symbol: "X1-A", x: 400, y: 200, home: true, charted: true });
    expect(layout.gates).toEqual([]);
    expect(Number.isFinite(layout.fit.k)).toBe(true);
    expect(layout.nodes[0]?.hitRadius).toBeGreaterThan(0);
  });

  it("fits every point inside the padded frame", () => {
    const layout = buildGalaxyLayout([sys("X1-A", -500, -200), sys("X1-B", 900, 300), sys("X1-C", 0, 0)], frame, null);
    for (const n of layout.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(frame.padding - 0.001);
      expect(n.x).toBeLessThanOrEqual(frame.width - frame.padding + 0.001);
      expect(n.y).toBeGreaterThanOrEqual(frame.padding - 0.001);
      expect(n.y).toBeLessThanOrEqual(frame.height - frame.padding + 0.001);
    }
  });

  it("lists a system with a null or missing x, y or type as unplaced and draws no point or line for it", () => {
    const layout = buildGalaxyLayout(
      [
        sys("X1-A", 0, 0, { connections: ["X1-N", "X1-M", "X1-T"] }),
        sys("X1-B", 100, 0),
        sys("X1-N", null, 5),
        sys("X1-M", undefined, undefined),
        sys("X1-T", 3, 3, { type: null }),
      ],
      frame,
      null,
    );
    expect(layout.nodes.map((n) => n.symbol)).toEqual(["X1-A", "X1-B"]);
    expect(layout.unplaced).toEqual(["X1-M", "X1-N", "X1-T"]);
    expect(layout.gates).toEqual([]);
  });

  it("draws a gate listed from both ends once", () => {
    const layout = buildGalaxyLayout(
      [sys("X1-B", 100, 0, { connections: ["X1-A"] }), sys("X1-A", 0, 0, { connections: ["X1-B"] })],
      frame,
      null,
    );
    expect(layout.gates).toHaveLength(1);
    expect(layout.gates[0]).toMatchObject({ a: "X1-A", b: "X1-B" });
  });

  it("draws a gate listed from one end only, and none to a system that is not in the list or to itself", () => {
    const layout = buildGalaxyLayout(
      [sys("X1-A", 0, 0, { connections: ["X1-B", "X1-GONE", "X1-A"] }), sys("X1-B", 100, 0)],
      frame,
      null,
    );
    expect(layout.gates.map((g) => [g.a, g.b])).toEqual([["X1-A", "X1-B"]]);
  });

  it("gives the gate the positions of its two points", () => {
    const layout = buildGalaxyLayout([sys("X1-A", 0, 0, { connections: ["X1-B"] }), sys("X1-B", 100, 0)], frame, null);
    const [a, b] = layout.nodes;
    expect(layout.gates[0]).toMatchObject({ x1: a?.x, y1: a?.y, x2: b?.x, y2: b?.y });
  });

  it("rings no system when the home system is not in the list, or not known", () => {
    expect(buildGalaxyLayout([sys("X1-A", 0, 0)], frame, "X1-HQ").nodes.some((n) => n.home)).toBe(false);
    expect(buildGalaxyLayout([sys("X1-A", 0, 0)], frame, null).nodes.some((n) => n.home)).toBe(false);
  });

  it("keeps a not charted system as a point marked not charted", () => {
    const layout = buildGalaxyLayout([sys("X1-A", 0, 0, { charted: false }), sys("X1-B", 9, 9)], frame, null);
    expect(layout.nodes.map((n) => [n.symbol, n.charted])).toEqual([["X1-A", false], ["X1-B", true]]);
  });

  it("is empty for no systems, with a usable fit", () => {
    const layout = buildGalaxyLayout([], frame, null);
    expect(layout.nodes).toEqual([]);
    expect(layout.gates).toEqual([]);
    expect(layout.unplaced).toEqual([]);
    expect(Number.isFinite(layout.fit.k)).toBe(true);
  });

  it("gives the same output for any order of the input", () => {
    const systems = [
      sys("X1-A", 0, 0, { connections: ["X1-B", "X1-C"] }),
      sys("X1-B", 100, 50, { connections: ["X1-A"] }),
      sys("X1-C", -80, 120, { connections: ["X1-D"], charted: false }),
      sys("X1-D", 40, -90),
      sys("X1-E", null, null),
      sys("X1-10", 5, 5),
      sys("X1-9", 6, 6),
    ];
    const expected = buildGalaxyLayout(systems, frame, "X1-B");
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      expect(buildGalaxyLayout(shuffled(systems, seed), frame, "X1-B")).toEqual(expected);
    }
    expect(buildGalaxyLayout([...systems].reverse(), frame, "X1-B")).toEqual(expected);
  });
});
