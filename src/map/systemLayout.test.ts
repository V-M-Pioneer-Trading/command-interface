import { describe, expect, it } from "vitest";
import {
  buildSystemLayout,
  placeShips,
  shipRenderState,
  type BodyRadiusOptions,
  type LayoutNode,
  type LayoutWaypoint,
} from "./systemLayout";

// `traits` rides along to prove the layout hands the caller's record back untouched.
type TestWaypoint = LayoutWaypoint & { traits: never[] };

const wp = (symbol: string, type: string, x: number, y: number, orbits?: string): TestWaypoint => ({
  symbol,
  type,
  x,
  y,
  ...(orbits === undefined ? {} : { orbits }),
  traits: [],
});

/** Narrows away `undefined`/`null` so a missing value fails the test with a name, not a TypeError. */
function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`expected ${what}`);
  return value;
}

const nodeAt = (index: ReadonlyMap<string, LayoutNode>, symbol: string) =>
  must(index.get(symbol), `a node for ${symbol}`);

// SpaceTraders gives orbitals the exact same x/y as their parent — that
// co-location is the whole reason this layout exists.
const SYSTEM = [
  wp("X1-AA-P1", "PLANET", 0, 0),
  wp("X1-AA-M1", "MOON", 0, 0, "X1-AA-P1"),
  wp("X1-AA-M2", "MOON", 0, 0, "X1-AA-P1"),
  wp("X1-AA-A1", "ASTEROID", 40, 20),
];

function layoutOf(waypoints: TestWaypoint[], opts?: BodyRadiusOptions<LayoutNode<TestWaypoint>>) {
  return buildSystemLayout(waypoints, { width: 400, height: 400, padding: 40 }, opts);
}

describe("buildSystemLayout", () => {
  it("places every waypoint exactly once", () => {
    const { nodes, index } = layoutOf(SYSTEM);
    expect(nodes).toHaveLength(SYSTEM.length);
    expect(index.size).toBe(SYSTEM.length);
  });

  it("fans co-located orbitals off their parent instead of stacking them", () => {
    const { index } = layoutOf(SYSTEM);
    const p = nodeAt(index, "X1-AA-P1");
    const m1 = nodeAt(index, "X1-AA-M1");
    const m2 = nodeAt(index, "X1-AA-M2");

    expect(Math.hypot(m1.x - p.x, m1.y - p.y)).toBeGreaterThan(10);
    expect(Math.hypot(m2.x - p.x, m2.y - p.y)).toBeGreaterThan(10);
    // Two children sit opposite each other on the ring.
    expect(Math.hypot(m1.x - m2.x, m1.y - m2.y)).toBeCloseTo(
      2 * Math.hypot(m1.x - p.x, m1.y - p.y),
      6,
    );
  });

  it("marks orbitals and records the ring for its parent", () => {
    const { index, rings } = layoutOf(SYSTEM);
    expect(nodeAt(index, "X1-AA-M1").isOrbital).toBe(true);
    expect(nodeAt(index, "X1-AA-P1").isOrbital).toBe(false);
    expect(rings).toHaveLength(1);
    expect(rings[0]?.symbol).toBe("X1-AA-P1");
    expect(rings[0]?.childCount).toBe(2);
  });

  // Click targets pad out to `clearance`, so it must measure room to a
  // neighbour's drawn edge — not to its centre. Half the centre distance was
  // the earlier, wrong budget: a planet's icon already reaches past the
  // midpoint to its own moons.
  it("measures clearance to a neighbour's icon edge, not its centre", () => {
    const R = 6;
    const { nodes } = layoutOf(SYSTEM, { bodyRadius: () => R });
    for (const node of nodes) {
      const nearest = Math.min(
        ...nodes.filter((n) => n !== node).map((n) => Math.hypot(n.x - node.x, n.y - node.y)),
      );
      expect(node.clearance).toBeCloseTo(nearest - R, 9);
    }
  });

  it("gives a body less room when its neighbour is drawn larger", () => {
    const small = nodeAt(layoutOf(SYSTEM, { bodyRadius: () => 2 }).index, "X1-AA-P1").clearance;
    const large = nodeAt(layoutOf(SYSTEM, { bodyRadius: () => 12 }).index, "X1-AA-P1").clearance;
    expect(large).toBeLessThan(small);
  });

  it("never reports negative clearance for overlapping icons", () => {
    const { nodes } = layoutOf(SYSTEM, { bodyRadius: () => 500 });
    expect(nodes.every((n) => n.clearance === 0)).toBe(true);
  });

  it("reports infinite clearance for a lone waypoint", () => {
    const { nodes } = layoutOf([wp("X1-AA-P1", "PLANET", 0, 0)]);
    expect(nodes[0]?.clearance).toBe(Infinity);
  });

  it("is deterministic across rebuilds and input ordering", () => {
    const a = layoutOf(SYSTEM);
    const b = layoutOf([...SYSTEM].reverse());
    for (const node of a.nodes) {
      expect(nodeAt(b.index, node.symbol).x).toBeCloseTo(node.x, 9);
      expect(nodeAt(b.index, node.symbol).y).toBeCloseTo(node.y, 9);
    }
  });

  // Distances from the star (0, 0) 10, 100 and 1000 are drawn at 1000 * (r / 1000) ^ 0.45: 125.9, 354.8 and 1000.
  const COMPRESSED_GAP_RATIO = (354.8 - 125.9) / (1000 - 354.8);
  const gapRatio = (index: ReadonlyMap<string, LayoutNode>) =>
    (nodeAt(index, "MID").x - nodeAt(index, "NEAR").x) / (nodeAt(index, "FAR").x - nodeAt(index, "MID").x);

  it("compresses distances from the star before fitting, keeping order", () => {
    const line = [wp("NEAR", "PLANET", 10, 0), wp("MID", "PLANET", 100, 0), wp("FAR", "PLANET", 1000, 0)];
    const ratio = gapRatio(layoutOf(line).index);
    expect(ratio).toBeCloseTo(COMPRESSED_GAP_RATIO, 2);
    // Uncompressed it would be (100 - 10) / (1000 - 100) = 0.1.
    expect(ratio).toBeGreaterThan(0.3);
  });

  it("compresses an orbit cycle's members too, away from the origin", () => {
    const cyclic = [
      wp("NEAR", "PLANET", 10, 0),
      wp("MID", "MOON", 100, 0, "CYCLE"),
      wp("CYCLE", "MOON", 100, 0, "MID"),
      wp("FAR", "PLANET", 1000, 0),
    ];
    const { index } = layoutOf(cyclic);
    expect(gapRatio(index)).toBeCloseTo(COMPRESSED_GAP_RATIO, 2);
  });

  it("does not hang or drop waypoints when `orbits` forms a cycle", () => {
    const cyclic = [wp("A", "MOON", 0, 0, "B"), wp("B", "MOON", 0, 0, "A")];
    const { nodes } = layoutOf(cyclic);
    expect(nodes.map((n) => n.symbol).sort()).toEqual(["A", "B"]);
  });

  // Regression: every close pair observed in the real X1-DT69 system was a
  // collision between two *different* families, because each ring was seeded
  // independently from hash(parent).
  it("aims each ring's widest gap at the nearest other body", () => {
    const pair = [
      wp("A-P1", "PLANET", 0, 0),
      wp("A-M1", "MOON", 0, 0, "A-P1"),
      wp("B-P1", "PLANET", 30, 0),
      wp("B-M1", "MOON", 30, 0, "B-P1"),
    ];
    const { index } = layoutOf(pair);
    const a = nodeAt(index, "A-P1");
    const b = nodeAt(index, "B-P1");
    const am = nodeAt(index, "A-M1");
    const bm = nodeAt(index, "B-M1");

    // Each lone moon should sit on the far side of its planet from the other.
    expect(Math.hypot(am.x - b.x, am.y - b.y)).toBeGreaterThan(Math.hypot(a.x - b.x, a.y - b.y));
    expect(Math.hypot(bm.x - a.x, bm.y - a.y)).toBeGreaterThan(Math.hypot(a.x - b.x, a.y - b.y));
    // …and therefore nowhere near each other.
    expect(Math.hypot(am.x - bm.x, am.y - bm.y)).toBeGreaterThan(Math.hypot(a.x - b.x, a.y - b.y));
  });

  it("keeps nested orbitals on the far side of their own parent", () => {
    const nested = [
      wp("N-P1", "PLANET", 0, 0),
      wp("N-M1", "MOON", 0, 0, "N-P1"),
      wp("N-S1", "ORBITAL_STATION", 0, 0, "N-M1"),
    ];
    const { index } = layoutOf(nested);
    const p = nodeAt(index, "N-P1");
    const m = nodeAt(index, "N-M1");
    const s = nodeAt(index, "N-S1");
    expect(Math.hypot(s.x - p.x, s.y - p.y)).toBeGreaterThan(Math.hypot(m.x - p.x, m.y - p.y));
  });

  it("ignores an `orbits` pointing at a waypoint outside the system list", () => {
    const orphan = [wp("X1-AA-M9", "MOON", 3, 4, "X1-ZZ-P9")];
    const { nodes } = layoutOf(orphan);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.isOrbital).toBe(false);
  });
});

describe("shipRenderState", () => {
  const { index } = layoutOf(SYSTEM);

  it("resolves a docked ship to its own waypoint, not its parent body", () => {
    const moon = nodeAt(index, "X1-AA-M1");
    const planet = nodeAt(index, "X1-AA-P1");
    const pos = must(
      shipRenderState({ status: "DOCKED", waypointSymbol: "X1-AA-M1" }, index, Date.now()),
      "a position",
    );
    expect(pos.x).toBeCloseTo(moon.x, 9);
    expect(pos.y).toBeCloseTo(moon.y, 9);
    expect(pos.x === planet.x && pos.y === planet.y).toBe(false);
  });

  it("interpolates a transit by symbol, ignoring the API's raw route coords", () => {
    const origin = nodeAt(index, "X1-AA-P1");
    const dest = nodeAt(index, "X1-AA-M1");
    const start = 1_000_000;
    const nav = {
      status: "IN_TRANSIT",
      route: {
        // Raw coords are identical here — a coordinate-based renderer would
        // draw this ship as motionless on top of the planet.
        origin: { symbol: "X1-AA-P1", x: 0, y: 0 },
        destination: { symbol: "X1-AA-M1", x: 0, y: 0 },
        departureTime: new Date(start).toISOString(),
        arrival: new Date(start + 1000).toISOString(),
      },
    };

    const mid = must(shipRenderState(nav, index, start + 500), "a position");
    expect(mid.x).toBeCloseTo((origin.x + dest.x) / 2, 6);
    expect(mid.y).toBeCloseTo((origin.y + dest.y) / 2, 6);

    expect(must(shipRenderState(nav, index, start - 5_000), "a position").x).toBeCloseTo(origin.x, 6);
    expect(must(shipRenderState(nav, index, start + 5_000), "a position").x).toBeCloseTo(dest.x, 6);
  });

  it("points the sprite along the route", () => {
    const nav = {
      status: "IN_TRANSIT",
      route: {
        origin: { symbol: "X1-AA-P1" },
        destination: { symbol: "X1-AA-A1" },
        departureTime: new Date(0).toISOString(),
        arrival: new Date(1000).toISOString(),
      },
    };
    const a = nodeAt(index, "X1-AA-P1");
    const b = nodeAt(index, "X1-AA-A1");
    const expected = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 90;
    expect(must(shipRenderState(nav, index, 500), "a position").angle).toBeCloseTo(expected, 6);
  });

  it("returns null rather than NaN for a ship whose waypoint is unknown", () => {
    expect(shipRenderState({ status: "DOCKED", waypointSymbol: "X1-ZZ-Q1" }, index, 0)).toBeNull();
    expect(shipRenderState(null, index, 0)).toBeNull();
  });
});

describe("placeShips", () => {
  const { index } = layoutOf(SYSTEM);
  const idle = (symbol: string, at: string) => ({
    symbol,
    nav: { status: "IN_ORBIT", waypointSymbol: at },
  });

  // Regression: ships rendered dead-centre on their waypoint left a planet with
  // three ships on it only 16% clickable, and stacked those ships on each other.
  it("parks idle ships clear of the body's own radius", () => {
    const body = nodeAt(index, "X1-AA-P1");
    const [placed] = placeShips([idle("S1", "X1-AA-P1")], index, 0, { bodyRadius: () => 12 });
    const { pos } = must(placed, "a placed ship");
    expect(Math.hypot(pos.x - body.x, pos.y - body.y)).toBeGreaterThan(12);
  });

  // A constant park radius large enough for a gas giant would fling a moon's
  // ships onto its parent planet, so the radius follows the body.
  it("scales the park radius with the body it is parked at", () => {
    const body = nodeAt(index, "X1-AA-P1");
    const distanceFor = (r: number) => {
      const [p] = placeShips([idle("S1", "X1-AA-P1")], index, 0, { bodyRadius: () => r });
      const { pos } = must(p, "a placed ship");
      return Math.hypot(pos.x - body.x, pos.y - body.y);
    };
    expect(distanceFor(15)).toBeGreaterThan(distanceFor(6));
  });

  it("fans several ships at one body evenly instead of stacking them", () => {
    const ships = [idle("S1", "X1-AA-P1"), idle("S2", "X1-AA-P1"), idle("S3", "X1-AA-P1")];
    const placed = placeShips(ships, index, 0);
    expect(placed).toHaveLength(3);
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const a = must(placed[i], "a placed ship").pos;
        const b = must(placed[j], "a placed ship").pos;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        expect(d).toBeGreaterThan(10);
      }
    }
  });

  it("keeps a ship's slot stable when the fleet list reorders", () => {
    const ships = [idle("S1", "X1-AA-P1"), idle("S2", "X1-AA-P1")];
    const forward = placeShips(ships, index, 0);
    const reversed = placeShips([...ships].reverse(), index, 0);
    for (const { ship, pos } of forward) {
      const other = must(
        reversed.find((p) => p.ship.symbol === ship.symbol),
        "the same ship in the reversed placement",
      );
      expect(other.pos.x).toBeCloseTo(pos.x, 9);
      expect(other.pos.y).toBeCloseTo(pos.y, 9);
    }
  });

  it("leaves in-transit ships on the line between waypoints", () => {
    const start = 1_000_000;
    const transiting = {
      symbol: "S9",
      nav: {
        status: "IN_TRANSIT",
        route: {
          origin: { symbol: "X1-AA-P1" },
          destination: { symbol: "X1-AA-A1" },
          departureTime: new Date(start).toISOString(),
          arrival: new Date(start + 1000).toISOString(),
        },
      },
    };
    const a = nodeAt(index, "X1-AA-P1");
    const b = nodeAt(index, "X1-AA-A1");
    const placed = must(placeShips([transiting], index, start + 500)[0], "a placed ship");
    expect(placed.pos.x).toBeCloseTo((a.x + b.x) / 2, 6);
    expect(placed.pos.y).toBeCloseTo((a.y + b.y) / 2, 6);
  });

  it("drops ships whose waypoint isn't in this system", () => {
    expect(placeShips([idle("S1", "X1-ZZ-Q9")], index, 0)).toEqual([]);
  });
});
