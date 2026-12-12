import { describe, expect, it } from "vitest";
import {
  CROWDED_OVER,
  FAR_SPRITE_HALF_PX,
  NEAR_SCALE,
  arrangeShips,
  crowdBox,
  crowdListAnchor,
  numberOf,
  type Arranged,
  type Box,
  type Crowd,
} from "./shipCrowds";
import { buildSystemLayout, placeShips, type PlaceableShip } from "./systemLayout";
import { iconScreenSize } from "./viewport";

const BODY = 12; // a planet's drawn radius at zoom 1, base units
const bodyRadius = () => BODY;
const WAYPOINTS = [
  { symbol: "X1-AA-P1", type: "PLANET", x: 0, y: 0 },
  { symbol: "X1-AA-P2", type: "PLANET", x: 100, y: 60 },
  { symbol: "X1-AA-P3", type: "PLANET", x: -90, y: 40 },
];
const layout = buildSystemLayout(WAYPOINTS, { width: 900, height: 600, padding: 44 }, { bodyRadius });
const HOME = "X1-AA-P1";
const home = layout.index.get(HOME);
if (!home) throw new Error("no home node");

const FAR = 1.5;
const NEAR = NEAR_SCALE;
const bodyPx = (scale: number) => iconScreenSize(BODY * 2, scale) / 2;

interface TestShip extends PlaceableShip {
  symbol: string;
}
const parked = (symbol: string, at = HOME): TestShip => ({ symbol, nav: { status: "IN_ORBIT", waypointSymbol: at } });
const flying = (symbol: string): TestShip => ({
  symbol,
  nav: {
    status: "IN_TRANSIT",
    waypointSymbol: "X1-AA-P2",
    route: {
      origin: { symbol: HOME },
      destination: { symbol: "X1-AA-P2" },
      departureTime: "2026-01-01T00:00:00.000Z",
      arrival: "2026-01-01T01:00:00.000Z",
    },
  },
});

const KINDS = ["mining", "contract", "scout"];
const kindOf = (symbol: string) => KINDS[Number(numberOf(symbol)) % KINDS.length] ?? "mining";
const fleet = (n: number, at = HOME) => Array.from({ length: n }, (_, i) => parked(`VNM-${String(i + 1)}`, at));

function arrange(
  ships: TestShip[],
  scale: number,
  opts: { picked?: string | null; kindOf?: (s: string) => string; manual?: (s: string) => boolean } = {},
) {
  const placed = placeShips(ships, layout.index, Date.parse("2026-01-01T00:30:00.000Z"), { bodyRadius });
  return arrangeShips(placed, layout.index, { scale, bodyRadius, kindOf, picked: null, ...opts });
}

const symbols = (arranged: Arranged<TestShip>[]) => arranged.map((a) => a.ship.symbol).sort();

/** A ship's box on screen, relative to the body, in px. */
const boxOf = (a: Arranged<TestShip>, scale: number) => {
  const cx = (a.pos.x - home.x) * scale;
  const cy = (a.pos.y - home.y) * scale;
  const b = crowdBox(a.label === "full" ? a.ship.symbol : numberOf(a.ship.symbol));
  return { left: cx + b.left, right: cx + b.right, top: cy + b.top, bottom: cy + b.bottom };
};
const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const anyOverlap = (boxes: Box[]) => boxes.some((a, i) => boxes.slice(i + 1).some((b) => overlap(a, b)));
/** The nearest a box comes to the body's centre. */
const nearestTo = (box: Box) => {
  const dx = box.left > 0 ? box.left : box.right < 0 ? -box.right : 0;
  const dy = box.top > 0 ? box.top : box.bottom < 0 ? -box.bottom : 0;
  return Math.hypot(dx, dy);
};
const blockBox = (b: Crowd["blocks"][number]): Box => ({ left: b.x, right: b.x + b.w, top: b.y, bottom: b.y + b.h });

describe("numberOf", () => {
  it("is the part after the last dash, the whole symbol without one", () => {
    expect(numberOf("RADOMSKY-12")).toBe("12");
    expect(numberOf("A-B-C-7")).toBe("7");
    expect(numberOf("SOLO")).toBe("SOLO");
  });
});

describe("a place with at most three ships", () => {
  it("is placed exactly as placeShips does, every ship named in full, no crowd", () => {
    expect(CROWDED_OVER).toBe(3);
    const ships = fleet(3);
    const out = arrange(ships, FAR);
    const plain = placeShips(ships, layout.index, Date.parse("2026-01-01T00:30:00.000Z"), { bodyRadius });
    expect(out.crowds).toEqual([]);
    expect(out.ships.map((a) => ({ ship: a.ship, pos: a.pos }))).toEqual(plain);
    expect(out.ships.every((a) => a.label === "full")).toBe(true);
    // and at the near zoom too
    expect(arrange(ships, NEAR).ships.map((a) => a.pos)).toEqual(plain.map((p) => p.pos));
  });
});

describe("far: a crowded place shows blocks, no sprites", () => {
  const ships = fleet(100);
  const out = arrange(ships, FAR);

  it("draws no ship at the place and one block per kind with its count", () => {
    expect(out.ships).toEqual([]);
    expect(out.crowds).toHaveLength(1);
    const crowd = out.crowds[0];
    expect(crowd?.waypoint).toBe(HOME);
    expect(crowd?.total).toBe(100);
    const counts = Object.fromEntries((crowd?.blocks ?? []).map((b) => [b.kind, b.count]));
    expect(counts).toEqual({ mining: 33, contract: 34, scout: 33 });
    // the block's ships, numbered in order, for the list
    const first = crowd?.blocks.find((b) => b.kind === "scout");
    expect(first?.ships.slice(0, 3)).toEqual(["VNM-2", "VNM-5", "VNM-8"]);
  });

  it("keeps the blocks apart and clear of the body, at every far zoom", () => {
    for (const scale of [1, FAR, 3, NEAR - 0.01]) {
      const { crowds } = arrange(ships, scale);
      const boxes = (crowds[0]?.blocks ?? []).map(blockBox);
      expect(boxes).toHaveLength(3);
      expect(anyOverlap(boxes)).toBe(false);
      for (const b of boxes) expect(nearestTo(b)).toBeGreaterThanOrEqual(bodyPx(scale));
    }
  });

  it("keeps a picked ship's full chip and sprite clear of the blocks and the body, for every pick, at every far zoom", () => {
    const hundred = fleet(100);
    for (const scale of [1, FAR, 3, NEAR - 0.01]) {
      for (const s of hundred) {
        const { ships: drawn, crowds } = arrange(hundred, scale, { picked: s.symbol });
        const [a] = drawn;
        expect(drawn).toHaveLength(1);
        expect(a?.ship.symbol).toBe(s.symbol);
        const b = crowdBox(s.symbol, FAR_SPRITE_HALF_PX);
        const cx = ((a?.pos.x ?? 0) - home.x) * scale;
        const cy = ((a?.pos.y ?? 0) - home.y) * scale;
        const box = { left: cx + b.left, right: cx + b.right, top: cy + b.top, bottom: cy + b.bottom };
        for (const block of crowds[0]?.blocks ?? []) expect(overlap(box, blockBox(block))).toBe(false);
        expect(nearestTo(box)).toBeGreaterThanOrEqual(bodyPx(scale));
      }
    }
  });

  it("puts a crowd where its body is", () => {
    expect(out.crowds[0]).toMatchObject({ x: home.x, y: home.y });
  });
});

describe("always named in full", () => {
  it("keeps the picked ship as a sprite with its full name, and leaves it out of the counts, at any zoom", () => {
    const ships = fleet(10);
    const far = arrange(ships, FAR, { picked: "VNM-3" });
    expect(far.ships.map((a) => [a.ship.symbol, a.label])).toEqual([["VNM-3", "full"]]);
    expect(far.crowds[0]?.blocks.reduce((n, b) => n + b.count, 0)).toBe(9);
    expect(far.crowds[0]?.total).toBe(10);
    const near = arrange(ships, NEAR, { picked: "VNM-3" });
    expect(near.ships).toHaveLength(10);
    expect(near.ships.filter((a) => a.label === "full").map((a) => a.ship.symbol)).toEqual(["VNM-3"]);
  });

  it("counts the picked ship when deciding a place is crowded: a pick at a place of four does not flip it to sprites", () => {
    const out = arrange(fleet(4), FAR, { picked: "VNM-1" });
    expect(out.crowds).toHaveLength(1);
    expect(out.ships.map((a) => a.ship.symbol)).toEqual(["VNM-1"]);
  });

  it("keeps ships under way (not counted, not hidden) and a ship alone at its place", () => {
    const ships = [...fleet(10), flying("VNM-90"), parked("VNM-91", "X1-AA-P3")];
    for (const scale of [FAR, NEAR]) {
      const out = arrange(ships, scale);
      const full = out.ships.filter((a) => a.label === "full").map((a) => a.ship.symbol);
      expect(full.sort()).toEqual(["VNM-90", "VNM-91"]);
      expect(out.crowds[0]?.total).toBe(10);
    }
  });

  it("does not count ships under way toward a crowd", () => {
    const ships = [...fleet(3), flying("VNM-90"), flying("VNM-91")];
    expect(arrange(ships, FAR).crowds).toEqual([]);
  });
});

describe("a manual ship (meta#191)", () => {
  const manual = (s: string) => Number(numberOf(s)) % 5 === 0;

  it("is never folded into a crowd: named in full, drawn as a ship, at any zoom, and in no block or ring", () => {
    const ships = fleet(100);
    const handFlown = ships.filter((s) => manual(s.symbol)).map((s) => s.symbol);
    expect(handFlown.length).toBe(20);
    for (const scale of [FAR, NEAR]) {
      const out = arrange(ships, scale, { manual });
      const full = out.ships.filter((a) => handFlown.includes(a.ship.symbol));
      expect(full.map((a) => a.ship.symbol).sort()).toEqual([...handFlown].sort());
      expect(full.every((a) => a.label === "full" && !a.compact)).toBe(true);
      const inBlocks = out.crowds.flatMap((c) => c.blocks.flatMap((b) => b.ships));
      expect(inBlocks.some((s) => handFlown.includes(s))).toBe(false);
      expect(out.crowds[0]?.blocks.reduce((n, b) => n + b.count, 0)).toBe(80);
    }
  });

  it("does not count toward the crowd threshold, so a place of three hand-less ships and one manual ship is no crowd", () => {
    const ships = fleet(4);
    const out = arrange(ships, FAR, { manual: (s) => s === "VNM-4" });
    expect(out.crowds).toEqual([]);
    expect(out.ships.every((a) => a.label === "full")).toBe(true);
    expect(arrange(ships, FAR).crowds).toHaveLength(1);
  });

  it("is still one of the crowd's total, which the Fleet link lists", () => {
    const out = arrange(fleet(10), FAR, { manual: (s) => s === "VNM-1" });
    expect(out.crowds[0]?.total).toBe(10);
  });
});

describe("near: every ship of a crowded place has its own spot", () => {
  for (const n of [40, 100]) {
    it(`${String(n)} ships: a number chip each, no two boxes overlap, all clear of the body`, () => {
      const out = arrange(fleet(n), NEAR);
      expect(out.ships).toHaveLength(n);
      expect(out.ships.every((a) => a.label === "number")).toBe(true);
      const boxes = out.ships.map((a) => boxOf(a, NEAR));
      expect(anyOverlap(boxes)).toBe(false);
      for (const b of boxes) expect(nearestTo(b)).toBeGreaterThanOrEqual(bodyPx(NEAR));
    });
  }

  for (const n of [40, 100]) {
    it(`${String(n)} ships: the kind blocks stay, clear of every chip, the picked full chip and the body`, () => {
      for (const picked of [null, "VNM-17", "VNM-3"]) {
        const out = arrange(fleet(n), NEAR, { picked });
        const blocks = (out.crowds[0]?.blocks ?? []).map(blockBox);
        expect(blocks).toHaveLength(3);
        expect(anyOverlap(blocks)).toBe(false);
        for (const a of out.ships) for (const b of blocks) expect(overlap(boxOf(a, NEAR), b)).toBe(false);
        for (const b of blocks) expect(nearestTo(b)).toBeGreaterThanOrEqual(bodyPx(NEAR));
        const counted = (out.crowds[0]?.blocks ?? []).reduce((sum, b) => sum + b.count, 0);
        expect(counted).toBe(picked === null ? n : n - 1);
      }
    });
  }

  it("lets a neighbour under the picked full chip stay a ship of its own, in its own place", () => {
    const plain = arrange(fleet(100), NEAR);
    const out = arrange(fleet(100), NEAR, { picked: "VNM-17" });
    const full = out.ships.at(-1);
    expect(full?.ship.symbol).toBe("VNM-17");
    const fullBox = full ? boxOf(full, NEAR) : null;
    const covered = out.ships.filter((a) => a !== full && fullBox && overlap(boxOf(a, NEAR), fullBox));
    // the long name does reach a neighbour (accepted: no space is reserved), and that neighbour has not moved
    expect(covered.length).toBeGreaterThan(0);
    for (const a of covered) {
      const was = plain.ships.find((p) => p.ship.symbol === a.ship.symbol);
      expect([a.pos.x, a.pos.y]).toEqual([was?.pos.x, was?.pos.y]);
    }
  });

  it("leaves every ship where it was when one is picked, the picked one painted last", () => {
    const before = arrange(fleet(40), NEAR);
    const after = arrange(fleet(40), NEAR, { picked: "VNM-17" });
    const at = (o: typeof before) => new Map(o.ships.map((a) => [a.ship.symbol, [a.pos.x, a.pos.y]]));
    expect(at(after)).toEqual(at(before));
    expect(after.ships.at(-1)?.ship.symbol).toBe("VNM-17");
    expect(after.ships.at(-1)?.label).toBe("full");
  });

  it("gives one kind of work one ring before the next kind starts", () => {
    const out = arrange(fleet(12), NEAR);
    const dist = (a: Arranged<TestShip>) => Math.hypot(a.pos.x - home.x, a.pos.y - home.y) * NEAR;
    const radii = (kind: string) => out.ships.filter((a) => kindOf(a.ship.symbol) === kind).map(dist);
    const rings = KINDS.map((k) => radii(k)).sort((a, b) => Math.min(...a) - Math.min(...b));
    for (const r of rings) expect(Math.max(...r) - Math.min(...r)).toBeLessThan(1e-6);
    expect(Math.min(...(rings[1] ?? []))).toBeGreaterThan(Math.max(...(rings[0] ?? [])));
    expect(Math.min(...(rings[2] ?? []))).toBeGreaterThan(Math.max(...(rings[1] ?? [])));
  });
});

describe("the same ships in any order land in the same places", () => {
  const ships = [...fleet(30), flying("VNM-90")];
  const shuffled = [...ships].reverse().sort((a, b) => (a.symbol.length - b.symbol.length) * (a.symbol.charCodeAt(5) % 3 - 1));
  const byShip = (arranged: Arranged<TestShip>[]) =>
    new Map(arranged.map((a) => [a.ship.symbol, [a.pos.x, a.pos.y, a.label]]));
  for (const [name, scale] of [["far", FAR], ["near", NEAR]] as const) {
    it(name, () => {
      const a = arrange(ships, scale, { picked: "VNM-4" });
      const b = arrange(shuffled, scale, { picked: "VNM-4" });
      expect(symbols(a.ships)).toEqual(symbols(b.ships));
      expect(byShip(b.ships)).toEqual(byShip(a.ships));
      expect(b.crowds).toEqual(a.crowds);
    });
  }
});

describe("without a kind of work", () => {
  it("is one kind: a single block", () => {
    const placed = placeShips(fleet(5), layout.index, 0, { bodyRadius });
    const out = arrangeShips(placed, layout.index, { scale: FAR, bodyRadius, picked: null });
    expect(out.crowds[0]?.blocks).toHaveLength(1);
    expect(out.crowds[0]?.blocks[0]?.count).toBe(5);
  });
});

describe("a crowd's drawn extent (top, bottom)", () => {
  const cases = [
    ["far", FAR, 100, null],
    ["far, one picked", FAR, 100, "VNM-4"],
    ["near, 40 ships", NEAR, 40, null],
    ["near, 100 ships", NEAR, 100, null],
    ["near, 40 ships, one picked", NEAR, 40, "VNM-4"],
  ] as const;
  for (const [name, scale, n, picked] of cases) {
    it(`${name}: top is at or above every block, bottom at or below the body and every drawn ship`, () => {
      const out = arrange(fleet(n), scale, { picked, kindOf });
      const crowd = out.crowds[0];
      if (!crowd) throw new Error("no crowd");
      expect(crowd.top).toBeLessThanOrEqual(Math.min(...crowd.blocks.map((b) => b.y)));
      expect(crowd.bottom).toBeGreaterThanOrEqual(bodyPx(scale));
      for (const a of out.ships) expect(crowd.bottom + 1e-9).toBeGreaterThanOrEqual(boxOf(a, scale).bottom);
    });
  }

  it("far without a pick is the body's radius; far with a pick is the picked ship's box bottom", () => {
    expect(arrange(fleet(10), FAR, { kindOf }).crowds[0]?.bottom).toBeCloseTo(bodyPx(FAR));
    const picked = arrange(fleet(10), FAR, { picked: "VNM-4", kindOf });
    const a = picked.ships.find((s) => s.ship.symbol === "VNM-4");
    if (!a) throw new Error("no picked ship");
    expect(picked.crowds[0]?.bottom).toBeCloseTo((a.pos.y - home.y) * FAR + FAR_SPRITE_HALF_PX);
  });
});

describe("crowdListAnchor", () => {
  // Body at screen y 90 (20 * 2 + 50): the blocks' top edge at 60, the lowest drawn box at 100.
  const crowd = { waypoint: "W", x: 10, y: 20, total: 5, blocks: [], top: -30, bottom: 10 } satisfies Crowd;
  const view = { scale: 2, tx: 100, ty: 50 };

  it("sits centred on the body and follows the view", () => {
    expect(crowdListAnchor(crowd, view, 600).x).toBe(120);
    expect(crowdListAnchor(crowd, { scale: 3, tx: 7, ty: 50 }, 600).x).toBe(37);
  });

  it("goes below the lowest drawn box when there is more room below, a gap off its edge", () => {
    const a = crowdListAnchor(crowd, view, 600);
    expect(a.above).toBe(false);
    expect(a.y).toBeGreaterThan(100);
  });

  it("goes above the blocks when there is more room above, a gap off their edge", () => {
    const a = crowdListAnchor(crowd, view, 130);
    expect(a.above).toBe(true);
    expect(a.y).toBeLessThan(60);
  });

  it("keeps the same gap on both sides", () => {
    expect(crowdListAnchor(crowd, view, 600).y - 100).toBe(60 - crowdListAnchor(crowd, view, 130).y);
  });

  it("takes below on a tie", () => {
    // 60 px free above the blocks, 60 below the lowest box
    expect(crowdListAnchor(crowd, view, 160).above).toBe(false);
  });
});
