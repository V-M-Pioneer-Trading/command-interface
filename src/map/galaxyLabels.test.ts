import { describe, expect, it } from "vitest";
import { type GalaxyLabelSystem, NAME_TOP_PX, placeGalaxyLabels, type Rect } from "./galaxyLabels";
import { galaxyShips } from "./galaxyShips";

const at = (symbol: string, x: number, y: number, over: Partial<GalaxyLabelSystem> = {}): GalaxyLabelSystem => ({
  symbol,
  x,
  y,
  label: symbol,
  charted: true,
  home: false,
  ships: undefined,
  ...over,
});
const fleet = (system: string, count: number) =>
  galaxyShips(
    [{ symbol: system }],
    Array.from({ length: count }, (_, i) => ({ symbol: `RADOMSKY-${String(i + 1)}`, nav: { systemSymbol: system } })),
    () => "mining",
    ["mining"],
  )[0];

const overlap = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** No shown label over another one, or over a neighbour's point. */
function expectClear(systems: GalaxyLabelSystem[], scale: number) {
  const placed = placeGalaxyLabels(systems, scale, null);
  const shown = systems.flatMap((s) => (placed.get(s.symbol)?.rects ?? []).map((r) => ({ s, r })));
  for (const a of shown) {
    for (const b of shown) if (a.s !== b.s) expect(overlap(a.r, b.r), `${a.s.symbol} over ${b.s.symbol}`).toBe(false);
    for (const o of systems) {
      const point = { x0: o.x * scale - 8, x1: o.x * scale + 8, y0: o.y * scale - 8, y1: o.y * scale + 8 };
      if (o !== a.s) expect(overlap(a.r, point), `${a.s.symbol} over the point of ${o.symbol}`).toBe(false);
    }
  }
  return placed;
}

describe("placeGalaxyLabels", () => {
  it("puts a lone system's name under its point, with its ships", () => {
    const placed = placeGalaxyLabels([at("X1-A", 0, 0, { ships: fleet("X1-A", 2) })], 1, null);
    expect(placed.get("X1-A")).toMatchObject({ side: "below", ships: true, dy: 0 });
    expect(Math.min(...(placed.get("X1-A")?.rects ?? []).map((r) => r.y0))).toBe(NAME_TOP_PX);
  });

  it.each([1, 2, 12])("never covers a neighbour's name or point where systems stand close (%i ships at each)", (count) => {
    const systems = [
      at("X1-BQ73", 0, 0, { home: true, label: "X1-BQ73 · home", ships: fleet("X1-BQ73", count) }),
      at("X1-KT4", 30, 18, { ships: fleet("X1-KT4", count) }),
      at("X1-ZZ9", -24, 40),
      at("X1-QQ1", 12, -60, { charted: false }),
      at("X1-FAR", 600, 300, { ships: fleet("X1-FAR", count) }),
    ];
    const placed = expectClear(systems, 1);
    expect(placed.get("X1-BQ73")?.side).not.toBe("none");
    expect(placed.get("X1-FAR")).toMatchObject({ side: "below", ships: true });
  });

  it("moves a name above its point when the place under it is taken", () => {
    const placed = expectClear([at("X1-A", 0, 0, { home: true }), at("X1-B", 0, 24)], 1);
    expect(placed.get("X1-A")?.side).toBe("above");
    expect(placed.get("X1-B")?.side).toBe("below");
  });

  it("leaves a name out where there is no room, the home system's last", () => {
    const placed = expectClear([at("X1-A", 0, 0), at("X1-B", 0, 0, { home: true })], 1);
    expect(placed.get("X1-B")?.side).toBe("below");
    expect(placed.get("X1-A")?.side).not.toBe("below");
  });

  it("gives every name its place again once zoomed in", () => {
    const systems = [at("X1-A", 0, 0, { ships: fleet("X1-A", 3) }), at("X1-B", 4, 6, { ships: fleet("X1-B", 3) })];
    const placed = expectClear(systems, 40);
    expect([...placed.values()].map((p) => [p.side, p.ships])).toEqual([["below", true], ["below", true]]);
  });
});
