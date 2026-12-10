import { describe, expect, it } from "vitest";
import { MAP_FIT_PADDING, buildSystemLayout, type LayoutNode } from "./systemLayout";
import { waypointBaseSize } from "./sprites/registry";
import { X1_PZ26 } from "./x1Pz26.fixture";

// The home system of the operator, recorded once (see the fixture's header): 83 waypoints, the farthest 787 units from
// the star, 57 asteroids, moons and stations on the planets' coordinates.

// The System map's canvas as measured at a 1440x900 window (908x656; the harness screenshots log it); the pad is the map's own.
const FRAME = { width: 908, height: 656, padding: MAP_FIT_PADDING };
const bodyRadius = (node: { type: string }) => waypointBaseSize(node.type) / 2;
const layout = buildSystemLayout(X1_PZ26, FRAME, { bodyRadius });
const roots = layout.nodes.filter((n) => !n.isOrbital);

const ASTEROIDS = new Set(["ASTEROID", "ENGINEERED_ASTEROID", "ASTEROID_BASE"]);
/** Real distance under which two bodies may touch: no exponent separates them, only zoom does. A fixed constant. */
const CLOSE_UNITS = 50;

describe("buildSystemLayout on X1-PZ26", () => {
  it("places all 83 waypoints, some of them orbitals", () => {
    expect(layout.nodes).toHaveLength(83);
    expect(roots.length).toBeLessThan(83);
    expect(roots.length).toBeGreaterThan(30);
  });

  it("keeps the farthest waypoint and every other non-orbital inside the fit, icon included", () => {
    const farthest = roots.reduce((a, b) =>
      Math.hypot(b.waypoint.x, b.waypoint.y) > Math.hypot(a.waypoint.x, a.waypoint.y) ? b : a,
    );
    expect(Math.hypot(farthest.waypoint.x, farthest.waypoint.y)).toBeGreaterThan(700);
    for (const n of roots) {
      const r = bodyRadius(n);
      expect(n.x - r, n.symbol).toBeGreaterThanOrEqual(0);
      expect(n.x + r, n.symbol).toBeLessThanOrEqual(FRAME.width);
      expect(n.y - r, n.symbol).toBeGreaterThanOrEqual(0);
      expect(n.y + r, n.symbol).toBeLessThanOrEqual(FRAME.height);
      // The padding is respected by the centre as well, not only by the icon.
      expect(n.x, n.symbol).toBeGreaterThanOrEqual(FRAME.padding - 1e-6);
      expect(n.x, n.symbol).toBeLessThanOrEqual(FRAME.width - FRAME.padding + 1e-6);
      expect(n.y, n.symbol).toBeGreaterThanOrEqual(FRAME.padding - 1e-6);
      expect(n.y, n.symbol).toBeLessThanOrEqual(FRAME.height - FRAME.padding + 1e-6);
    }
  });

  it("separates the icons of non-orbital waypoints at the fitted zoom, except asteroid pairs and pairs under 50 real units", () => {
    const clashes: string[] = [];
    const exempt = (a: LayoutNode, b: LayoutNode) =>
      (ASTEROIDS.has(a.type) && ASTEROIDS.has(b.type)) ||
      Math.hypot(a.waypoint.x - b.waypoint.x, a.waypoint.y - b.waypoint.y) < CLOSE_UNITS;
    roots.forEach((a, i) => {
      for (const b of roots.slice(i + 1)) {
        if (exempt(a, b)) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < bodyRadius(a) + bodyRadius(b)) clashes.push(`${a.symbol} ${b.symbol}`);
      }
    });
    expect(clashes).toEqual([]);
  });

  it("is the same for any input order", () => {
    const shuffled = [...X1_PZ26].reverse();
    const again = buildSystemLayout(shuffled, FRAME, { bodyRadius });
    for (const n of layout.nodes) {
      const m = again.index.get(n.symbol);
      expect(m?.x).toBeCloseTo(n.x, 6);
      expect(m?.y).toBeCloseTo(n.y, 6);
    }
  });

  it("keeps the raw record on every node, so distances shown stay real", () => {
    for (const n of layout.nodes) {
      const raw = X1_PZ26.find((w) => w.symbol === n.symbol);
      expect(n.waypoint).toBe(raw);
    }
  });
});
