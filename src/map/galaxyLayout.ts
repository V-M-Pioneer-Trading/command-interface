import { computeBounds, computeFit, project, type Fit } from "./viewport";

/** A known system as the galaxy level needs it (structural: the API type satisfies it). `x`, `y` and `type` may be null or missing ("not read yet"). */
export interface GalaxySystem {
  symbol: string;
  x?: number | null | undefined;
  y?: number | null | undefined;
  type?: string | null | undefined;
  charted: boolean;
  connections?: readonly string[] | undefined;
}

export interface GalaxyFrame {
  width: number;
  height: number;
  padding: number;
}

/** A system drawn as a point. `x`, `y` are base coordinates (container px at scale 1), as `project` gives them. */
export interface GalaxyNode {
  symbol: string;
  x: number;
  y: number;
  type: string;
  charted: boolean;
  home: boolean;
  /** How far from the point a click still hits it, in screen px (the drawing counter-scales it). */
  hitRadius: number;
}

/** One gate connection: one per unordered pair, `a` before `b` in symbol order, both ends placed. */
export interface GalaxyGate {
  a: string;
  b: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface GalaxyLayout {
  nodes: GalaxyNode[];
  gates: GalaxyGate[];
  /** Systems with no point: a null or missing `x`, `y` or `type`. They stay on the Systems list. */
  unplaced: string[];
  fit: Fit;
}

/** The point's drawn radius and the click's reach, screen px. */
export const GALAXY_NODE_RADIUS_PX = 8;
export const GALAXY_HIT_RADIUS_PX = 16;

/** The one symbol order of the galaxy level (layout, rows, start system): by code unit, not locale dependent, the same on every machine and for every input order ("X1-10" before "X1-9"). */
export const bySymbol = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const finite = (n: number | null | undefined): n is number => n != null && Number.isFinite(n);

/** The one rule for "has a point": a finite `x` and `y` and a `type`; null when the system has none. */
const placement = (s: Pick<GalaxySystem, "x" | "y" | "type">): { x: number; y: number; type: string } | null =>
  finite(s.x) && finite(s.y) && s.type != null ? { x: s.x, y: s.y, type: s.type } : null;

/** Whether a system has a point. The layout, the Systems rows and the count of unplaced systems all ask this one. */
export const isPlaced = (s: Pick<GalaxySystem, "x" | "y" | "type">): boolean => placement(s) !== null;

/**
 * The galaxy level's geometry, pure: the known systems with a position become points fitted into the frame (the one
 * point of a single known system is centred), the gate connections become one line per unordered pair, and the rest
 * are listed as unplaced. Deterministic: sorted by symbol first, so any permutation of the input gives the same output.
 * A connection to a system that is not in the list, or has no position, draws no line. `home` (null: not known, or not
 * in the list) gets `home: true` on its point only.
 *
 * shortcut: points that sit on the same galaxy position are drawn on top of each other (their names are kept apart by
 * `galaxyLabels`); upgrade when a real galaxy shows it.
 */
export function buildGalaxyLayout(systems: readonly GalaxySystem[], frame: GalaxyFrame, home: string | null): GalaxyLayout {
  const sorted = [...systems].sort((a, b) => bySymbol(a.symbol, b.symbol));
  const placed: { system: GalaxySystem; x: number; y: number; type: string }[] = [];
  const unplaced: string[] = [];
  for (const system of sorted) {
    const at = placement(system);
    if (at) placed.push({ system, ...at });
    else unplaced.push(system.symbol);
  }

  const fit = computeFit(computeBounds(placed), frame.width, frame.height, frame.padding);

  const nodes: GalaxyNode[] = placed.map(({ system, x, y, type }) => {
    const at = project(fit, x, y);
    return { symbol: system.symbol, x: at.x, y: at.y, type, charted: system.charted, home: system.symbol === home, hitRadius: GALAXY_HIT_RADIUS_PX };
  });
  const byKey = new Map(nodes.map((n) => [n.symbol, n]));

  const seen = new Set<string>();
  const gates: GalaxyGate[] = [];
  for (const { system: s } of placed) {
    for (const other of s.connections ?? []) {
      const [lo, hi] = s.symbol < other ? [s.symbol, other] : [other, s.symbol];
      const key = `${lo}\u0000${hi}`;
      const from = byKey.get(lo);
      const to = byKey.get(hi);
      if (lo === hi || seen.has(key) || !from || !to) continue;
      seen.add(key);
      gates.push({ a: lo, b: hi, x1: from.x, y1: from.y, x2: to.x, y2: to.y });
    }
  }
  gates.sort((g, h) => bySymbol(g.a, h.a) || bySymbol(g.b, h.b));

  return { nodes, gates, unplaced, fit };
}
