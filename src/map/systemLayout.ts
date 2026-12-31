import { compressRadial } from "./compress";
import { hash32 } from "./rand";
import { computeBounds, computeFit, project, type Fit } from "./viewport";

/** The slice of a waypoint the layout reads; the caller's full record rides along on `node.waypoint`. */
export interface LayoutWaypoint {
  symbol: string;
  type: string;
  x: number;
  y: number;
  orbits?: string;
}

export interface LayoutNode<W extends LayoutWaypoint = LayoutWaypoint> {
  symbol: string;
  type: string;
  /** Base-space position. */
  x: number;
  y: number;
  depth: number;
  parentSymbol: string | null;
  isOrbital: boolean;
  waypoint: W;
  /** Room before reaching another body's drawn icon; `Infinity` for a lone node. */
  clearance: number;
}

export interface OrbitRing {
  symbol: string;
  x: number;
  y: number;
  r: number;
  childCount: number;
}

export interface SystemLayout<W extends LayoutWaypoint = LayoutWaypoint> {
  /** The projection the nodes were placed with, so a resize can keep the view's centre (`refitView`). */
  fit: Fit;
  nodes: LayoutNode<W>[];
  index: Map<string, LayoutNode<W>>;
  rings: OrbitRing[];
}

/** Injected so this module stays free of sprite metrics. */
export interface BodyRadiusOptions<N> {
  bodyRadius?: (node: N) => number;
}

/**
 * Turns a system's waypoint list into positioned nodes.
 *
 * The interesting part: SpaceTraders gives orbitals (moons, orbital stations,
 * jump gates, fuel stations that `orbits` a body) the *exact same* x/y as their
 * parent. No amount of zoom separates them, so we fan them out onto a ring
 * around the parent. Ring radius is expressed in base coordinates, which means
 * it rides the zoom transform linearly while icons only grow by scale^0.3 —
 * zooming in genuinely spreads a cluster apart.
 */

const RING_BASE_RADIUS = 19;
const RING_RADIUS_PER_EXTRA_CHILD = 3.5;
const RING_DEPTH_FALLOFF = 0.55;

/** Stable per-symbol starting angle so a ring never reshuffles between renders. */
export function seededAngle(symbol: string): number {
  return (hash32(symbol) / 0xffffffff) * Math.PI * 2;
}

/**
 * Where to start laying children out on a ring.
 *
 * Rings used to be seeded purely from hash(parent), independently per parent.
 * In a dense real system that put a moon of one planet straight on top of a
 * station of the neighbouring planet — every close pair observed in X1-DT69 was
 * a collision between two *different* families, never within one ring.
 *
 * So: aim the widest gap in the ring at whatever is nearest. With `count`
 * children spaced `2pi/count` apart, offsetting the start by half a step puts
 * the crowded direction exactly between two children, which is the most
 * clearance available. Falls back to the hash when there is no neighbour.
 */
export function ringStartAngle(symbol: string, count: number, neighbourAngle: number | null): number {
  const step = (Math.PI * 2) / count;
  if (neighbourAngle === null) return seededAngle(symbol);
  return neighbourAngle + step / 2;
}

function ringRadius(childCount: number, depth: number): number {
  const extra = Math.max(0, childCount - 3) * RING_RADIUS_PER_EXTRA_CHILD;
  return (RING_BASE_RADIUS + extra) * Math.pow(RING_DEPTH_FALLOFF, depth);
}

/**
 * Leaves room for orbit-ring offsets and labels at the edge of the system. One value for every map that measures its
 * container (`SystemCanvas`), so a test of the layout fits with the padding the app uses.
 */
export const MAP_FIT_PADDING = 44;

/** The container a layout is fitted into, in px at zoom 1, and the margin kept free along its edges. */
export interface MapFrame {
  width: number;
  height: number;
  padding: number;
}

/**
 * @param waypoints raw SpaceTraders waypoints (needs symbol, type, x, y, orbits)
 * @param frame     the container to fit the system into. Distances from the star are compressed first (see
 *                  `compressRadial`), then the compressed system is fitted: no caller computes a fit of its own.
 *                  `node.waypoint` keeps the raw record, so every distance shown to a reader uses its real x/y.
 * @param bodyRadius reports a waypoint's drawn radius at zoom 1, used to budget
 *                   click targets. Injected rather than imported so this module
 *                   stays free of sprite metrics.
 * @returns { fit, nodes, index, rings } — nodes carry base-space x/y
 */
export function buildSystemLayout<W extends LayoutWaypoint>(
  waypoints: readonly W[] | null | undefined,
  frame: MapFrame,
  { bodyRadius }: BodyRadiusOptions<LayoutNode<W>> = {},
): SystemLayout<W> {
  // `Array.isArray` narrows a readonly array to `any[]`; the cast puts `W` back.
  const list: readonly W[] = Array.isArray(waypoints) ? (waypoints as readonly W[]) : [];
  // One compressed position per symbol: roots and the orbit-cycle fallback below both read this, never raw x/y.
  const compressed = compressRadial(list);
  const where = new Map(list.map((w, i) => [w.symbol, compressed[i] ?? w]));
  const fit = computeFit(computeBounds(compressed), frame.width, frame.height, frame.padding);
  const projected = (w: W) => {
    const c = where.get(w.symbol) ?? w;
    return project(fit, c.x, c.y);
  };
  const radiusOf = (node: LayoutNode<W>) => {
    return finiteOr(bodyRadius ? bodyRadius(node) : null, DEFAULT_BODY_RADIUS);
  };
  const bySymbol = new Map(list.map((w) => [w.symbol, w]));

  const childrenOf = new Map<string, W[]>();
  const roots: W[] = [];
  for (const w of list) {
    const parent = w.orbits && w.orbits !== w.symbol ? w.orbits : null;
    if (parent && bySymbol.has(parent)) {
      let siblings = childrenOf.get(parent);
      if (!siblings) {
        siblings = [];
        childrenOf.set(parent, siblings);
      }
      siblings.push(w);
    } else {
      roots.push(w);
    }
  }
  // Deterministic ordering — the API's list order is not guaranteed stable.
  childrenOf.forEach((kids) => kids.sort((a, b) => a.symbol.localeCompare(b.symbol)));

  const nodes: LayoutNode<W>[] = [];
  const rings: OrbitRing[] = [];
  const index = new Map<string, LayoutNode<W>>();
  const visited = new Set<string>();

  // Direction from a root toward the nearest other root — the direction its
  // orbitals most need to avoid. Roots are what's pinned in space, so this is
  // stable and needs computing only once per parent.
  function nearestRootAngle(x: number, y: number, selfSymbol: string): number | null {
    let best: { symbol: string; x: number; y: number } | null = null;
    let bestDist = Infinity;
    for (const other of rootPositions) {
      if (other.symbol === selfSymbol) continue;
      const d = Math.hypot(other.x - x, other.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best ? Math.atan2(best.y - y, best.x - x) : null;
  }

  function place(
    waypoint: W,
    x: number,
    y: number,
    depth: number,
    parentSymbol: string | null,
    parentX?: number,
    parentY?: number,
  ) {
    // `orbits` is server data; a cycle would otherwise recurse forever.
    if (visited.has(waypoint.symbol)) return;
    visited.add(waypoint.symbol);

    const node: LayoutNode<W> = {
      symbol: waypoint.symbol,
      type: waypoint.type,
      x,
      y,
      depth,
      parentSymbol,
      isOrbital: depth > 0,
      waypoint,
      // Placeholder: every node is assigned its real clearance below, once
      // all of them exist.
      clearance: 0,
    };
    nodes.push(node);
    index.set(node.symbol, node);

    const kids = childrenOf.get(waypoint.symbol) ?? [];
    if (kids.length === 0) return;

    const radius = ringRadius(kids.length, depth);
    rings.push({ symbol: waypoint.symbol, x, y, r: radius, childCount: kids.length });

    // Nested orbitals aim away from their own parent; roots aim away from the
    // nearest other root.
    const crowdedAngle =
      depth > 0 && parentX !== undefined && parentY !== undefined
        ? Math.atan2(parentY - y, parentX - x)
        : nearestRootAngle(x, y, waypoint.symbol);
    const start = ringStartAngle(waypoint.symbol, kids.length, crowdedAngle);
    const step = (Math.PI * 2) / kids.length;
    kids.forEach((kid, i) => {
      const angle = start + i * step;
      place(
        kid,
        x + Math.cos(angle) * radius,
        y + Math.sin(angle) * radius,
        depth + 1,
        waypoint.symbol,
        x,
        y,
      );
    });
  }

  roots.sort((a, b) => a.symbol.localeCompare(b.symbol));
  const rootPositions = roots.map((root) => {
    const p = projected(root);
    return { symbol: root.symbol, x: p.x, y: p.y };
  });

  for (const root of rootPositions) {
    const waypoint = bySymbol.get(root.symbol);
    if (waypoint) place(waypoint, root.x, root.y, 0, null);
  }

  // A cycle among orbitals would leave members unplaced — drop them at their
  // compressed position rather than silently losing waypoints off the map.
  for (const w of list) {
    if (visited.has(w.symbol)) continue;
    const p = projected(w);
    place(w, p.x, p.y, 0, null);
  }

  // How far a node may grow its click target before it reaches into the *drawn
  // icon* of another body. Half the distance to the nearest neighbour is not
  // the right budget: a planet's icon already extends past the midpoint to a
  // moon 19 units away, so a moon padded to 9.5 would sit on top of it.
  //
  // Measured with icons at their zoom-1 size. Icons shrink in these units as
  // you zoom in, so this stays a conservative floor at every zoom level.
  for (const a of nodes) {
    let clearance = Infinity;
    for (const b of nodes) {
      if (a === b) continue;
      const room = Math.hypot(a.x - b.x, a.y - b.y) - radiusOf(b);
      if (room < clearance) clearance = room;
    }
    a.clearance = Math.max(0, clearance);
  }

  return { fit, nodes, index, rings };
}

/**
 * Gap between a body's edge and the ships parked around it, in base
 * coordinates.
 *
 * Ships used to render dead-centre on their waypoint, which made the body
 * underneath almost unclickable — a planet with three ships on it measured 16%
 * clickable — and stacked those ships on top of each other. Parking them in a
 * ring clear of the body fixes both. The radius has to follow the body's own
 * size, not be a constant: one that clears a gas giant would fling a moon's
 * ships onto its parent planet.
 */
const SHIP_PARK_CLEARANCE = 18;
const DEFAULT_BODY_RADIUS = 8;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function finiteOr(value: number | null, fallback: number): number {
  return value !== null && Number.isFinite(value) ? value : fallback;
}

/** The slice of a ship's `nav` that placement reads. */
export interface NavState {
  status: string;
  waypointSymbol?: string;
  route?: {
    origin?: { symbol: string };
    destination?: { symbol: string };
    departureTime: string;
    arrival: string;
  };
}

export interface PlaceableShip {
  symbol: string;
  nav?: NavState;
}

export interface ShipPosition {
  x: number;
  y: number;
  /** Degrees; 0 = the sprite's own "up". */
  angle: number;
  /** A parked ship left of its body is -1: its chip goes outward, away from the body. Else the chip is to the right. */
  side?: -1 | 1;
}

/**
 * Where to draw a ship, in base coordinates.
 *
 * Route origin/destination carry the API's raw x/y, which for an orbital is the
 * *parent's* position — so a ship bound for a moon would visibly fly to the
 * planet. Everything resolves through the layout index by symbol instead.
 *
 * @returns { x, y, angle } | null — angle in degrees, 0 = sprite's own "up"
 */
export function shipRenderState(
  nav: NavState | null | undefined,
  index: ReadonlyMap<string, LayoutNode>,
  now: number,
): ShipPosition | null {
  if (!nav) return null;

  const routeDestination = nav.route?.destination?.symbol;
  // An empty destination symbol is as good as none, so `??` would not do.
  let destSymbol = nav.waypointSymbol;
  if (routeDestination) destSymbol = routeDestination;
  const dest = destSymbol ? index.get(destSymbol) : null;

  if (nav.status !== "IN_TRANSIT" || !nav.route) {
    return dest ? { x: dest.x, y: dest.y, angle: 0 } : null;
  }

  const originSymbol = nav.route.origin?.symbol;
  const origin = originSymbol === undefined ? undefined : index.get(originSymbol);
  if (!origin || !dest) return dest ? { x: dest.x, y: dest.y, angle: 0 } : null;

  const start = new Date(nav.route.departureTime).getTime();
  const end = new Date(nav.route.arrival).getTime();
  const t = end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : 1;

  const dx = dest.x - origin.x;
  const dy = dest.y - origin.y;
  return {
    x: lerp(origin.x, dest.x, t),
    y: lerp(origin.y, dest.y, t),
    // Sprites are drawn nose-up; atan2 gives 0deg pointing +x, hence the +90.
    angle: dx === 0 && dy === 0 ? 0 : (Math.atan2(dy, dx) * 180) / Math.PI + 90,
  };
}

/**
 * Positions for a whole fleet at once.
 *
 * Batched rather than per-ship because idle ships have to be fanned out evenly
 * around the body they're at, which needs to know how many share it. In-transit
 * ships are left on the straight line between waypoints.
 *
 * `bodyRadius(node)` reports a body's drawn radius in base units. It's injected
 * rather than imported so this module stays free of sprite metrics.
 */
export function placeShips<S extends PlaceableShip>(
  ships: readonly S[],
  index: ReadonlyMap<string, LayoutNode>,
  now: number,
  { bodyRadius }: BodyRadiusOptions<LayoutNode> = {},
): { ship: S; pos: ShipPosition }[] {
  const radiusOf = (symbol: string | undefined) => {
    const node = symbol === undefined ? undefined : index.get(symbol);
    return (
      finiteOr(node && bodyRadius ? bodyRadius(node) : null, DEFAULT_BODY_RADIUS) +
      SHIP_PARK_CLEARANCE
    );
  };
  const idleByWaypoint = new Map<string, S[]>();
  for (const ship of ships) {
    if (ship.nav?.status === "IN_TRANSIT") continue;
    const at = ship.nav?.waypointSymbol;
    if (!at) continue;
    let peers = idleByWaypoint.get(at);
    if (!peers) {
      peers = [];
      idleByWaypoint.set(at, peers);
    }
    peers.push(ship);
  }
  // Sorted so a ship keeps its slot as the poll reorders the fleet list.
  idleByWaypoint.forEach((list) => list.sort((a, b) => a.symbol.localeCompare(b.symbol)));

  const placed: { ship: S; pos: ShipPosition }[] = [];
  for (const ship of ships) {
    const pos = shipRenderState(ship.nav, index, now);
    if (!pos) continue;

    if (ship.nav?.status === "IN_TRANSIT") {
      placed.push({ ship, pos });
      continue;
    }

    const at = ship.nav?.waypointSymbol;
    const peers = (at === undefined ? undefined : idleByWaypoint.get(at)) ?? [ship];
    const slot = Math.max(0, peers.indexOf(ship));
    let seedKey = ship.symbol;
    if (at) seedKey = at;
    const angle = seededAngle(seedKey) + (slot * Math.PI * 2) / peers.length;
    const radius = radiusOf(at);
    placed.push({
      ship,
      pos: {
        ...pos,
        side: Math.cos(angle) < 0 ? -1 : 1,
        x: pos.x + Math.cos(angle) * radius,
        y: pos.y + Math.sin(angle) * radius,
      },
    });
  }
  return placed;
}

/**
 * The part of a flight still to fly: from the ship's placed position to the destination's node (by symbol, so a
 * moon's ends on its ring). `null` when the ship is not under way, the destination is unknown, or it has arrived
 * (a poll can still say IN_TRANSIT once progress is clamped to 1; a lerp is not always bit-equal to its end).
 */
export function remainingFlight(
  ship: { nav?: NavState },
  pos: { x: number; y: number },
  index: ReadonlyMap<string, LayoutNode>,
): { from: { x: number; y: number }; to: LayoutNode } | null {
  if (ship.nav?.status !== "IN_TRANSIT") return null;
  const to = index.get(ship.nav.route?.destination?.symbol ?? "");
  if (!to || Math.hypot(pos.x - to.x, pos.y - to.y) < 0.5) return null;
  return { from: { x: pos.x, y: pos.y }, to };
}
