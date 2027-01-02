import { describe, expect, it } from "vitest";
import themeCss from "../../styles/theme.css?raw";
import kindDotCss from "./KindDot.css?raw";
import activityCss from "../overview/ActivityTab.css?raw";
import panelsCss from "../system/SystemPanels.css?raw";
import type { Ship } from "../../api/agentService";
import type { ShipTask } from "../../api/automationService";
import { ALL, WORK_KINDS, failureCountOf, fleetView, pinWords, whereOf, type Chosen, type TaskRead, type WorkKind, phaseOf } from "./fleetView";

const ship = (
  symbol: string,
  system: string,
  extra: { status?: string; waypoint?: string; destination?: string; fuel?: [number, number]; cargo?: [number, number] } = {},
) =>
  ({
    symbol,
    nav: {
      systemSymbol: system,
      waypointSymbol: extra.waypoint ?? `${system}-A1`,
      status: extra.status ?? "DOCKED",
      route: { destination: { symbol: extra.destination ?? `${system}-B2` } },
    },
    fuel: { current: extra.fuel?.[0] ?? 50, capacity: extra.fuel?.[1] ?? 100 },
    cargo: { units: extra.cargo?.[0] ?? 0, capacity: extra.cargo?.[1] ?? 40 },
  }) as Ship;

const task = (kind: ShipTask["taskKind"], phase = "EXTRACT", asteroidWaypoint: string | null = "X1-A-F1") =>
  ({ taskKind: kind, phase, asteroidWaypoint }) as ShipTask;

const FLEET = [
  ship("S-10", "X1-A"),
  ship("S-2", "X1-A"),
  ship("S-3", "X1-B"),
  ship("S-4", "X1-B"),
  ship("S-5", "X1-C"),
  ship("S-6", "X1-C"),
  ship("S-7", "X1-A"),
];
const TASKS = new Map<string, TaskRead>([
  ["S-10", task("mining")],
  ["S-2", task("mining")],
  ["S-3", task("contract", "PURCHASE")],
  ["S-4", null],
  ["S-5", task("scout", "TRAVEL")],
  ["S-6", undefined],
  // S-7 has no entry at all: unknown too
]);
const all: Chosen = { kind: ALL, system: ALL, waypoint: ALL };

describe("fleetView counts", () => {
  const view = fleetView(FLEET, TASKS, all);

  it("counts every kind and system fleet-wide and sums to the total", () => {
    expect(view.total).toBe(7);
    expect(view.kinds).toEqual([
      { value: "mining", count: 2 },
      { value: "contract", count: 1 },
      { value: "scout", count: 1 },
      { value: "none", count: 1 },
      { value: "unknown", count: 2 },
    ]);
    expect(view.systems).toEqual([
      { value: "X1-A", count: 3 },
      { value: "X1-B", count: 2 },
      { value: "X1-C", count: 2 },
    ]);
    expect(view.kinds.reduce((n, k) => n + k.count, 0)).toBe(view.total);
    expect(view.systems.reduce((n, k) => n + k.count, 0)).toBe(view.total);
  });

  it("leaves out a kind with no ships", () => {
    const v = fleetView([ship("S-1", "X1-A")], new Map([["S-1", task("mining")]]), all);
    expect(v.kinds).toEqual([{ value: "mining", count: 1 }]);
  });

  it("keeps the kinds in the fixed order", () => {
    expect(WORK_KINDS.map((k) => k.value)).toEqual(["mining", "siphon", "contract", "scout", "construction", "manual", "none", "unknown"]);
    expect(WORK_KINDS.map((k) => k.label)).toEqual(["Mining", "Siphoning", "Contract", "Scout", "Construction", "Manual", "Idle pool", "Task unknown"]);
  });
});

describe("fleetView filters agree with the counts", () => {
  const base = fleetView(FLEET, TASKS, all);
  const kinds: (WorkKind | typeof ALL)[] = [ALL, ...base.kinds.map((k) => k.value)];
  const systems = [ALL, ...base.systems.map((s) => s.value)];

  const kindOf = (symbol: string): WorkKind => {
    const read = TASKS.get(symbol);
    return read === undefined ? "unknown" : read === null ? "none" : read.taskKind;
  };

  for (const kind of kinds) {
    for (const system of systems) {
      it(`kind ${kind} x system ${system}`, () => {
        const v = fleetView(FLEET, TASKS, { kind, system, waypoint: ALL });
        const expected = FLEET.filter(
          (s) => (kind === ALL || kindOf(s.symbol) === kind) && (system === ALL || s.nav.systemSymbol === system),
        ).length;
        expect(v.rows).toHaveLength(expected);
        if (system === ALL) {
          const countOfKind = kind === ALL ? base.total : base.kinds.find((k) => k.value === kind)?.count;
          expect(v.rows).toHaveLength(countOfKind ?? -1);
        }
        if (kind === ALL && system !== ALL) {
          expect(v.rows).toHaveLength(base.systems.find((s) => s.value === system)?.count ?? -1);
        }
        // the filters keep their choice and counts stay fleet-wide
        expect(v.kind).toBe(kind);
        expect(v.system).toBe(system);
        expect(v.kinds).toEqual(base.kinds);
        expect(v.systems).toEqual(base.systems);
      });
    }
  }

  it("an empty AND is no rows, not a fallback", () => {
    // no scout in X1-A, but scouts and X1-A both exist fleet-wide
    const v = fleetView(FLEET, TASKS, { kind: "scout", system: "X1-A", waypoint: ALL });
    expect(v.rows).toEqual([]);
    expect(v.kind).toBe("scout");
    expect(v.system).toBe("X1-A");
  });

  it("falls back to All for a kind or system with no ships fleet-wide", () => {
    const v = fleetView(FLEET, TASKS, { kind: "unknown", system: "X1-Z", waypoint: ALL });
    expect(v.system).toBe(ALL);
    expect(v.kind).toBe("unknown");
    const w = fleetView(
      [ship("S-1", "X1-A")],
      new Map([["S-1", task("mining")]]),
      { kind: "scout", system: "X1-A", waypoint: ALL },
    );
    expect(w.kind).toBe(ALL);
    expect(w.system).toBe("X1-A");
    expect(w.rows.map((r) => r.symbol)).toEqual(["S-1"]);
  });

  it("an empty fleet has no filters, all rows empty", () => {
    const v = fleetView([], new Map(), { kind: "mining", system: "X1-A", waypoint: ALL });
    expect(v).toMatchObject({ total: 0, rows: [], kinds: [], systems: [], kind: ALL, system: ALL });
  });
});

describe("fleetView waypoint filter", () => {
  const at = (symbol: string, waypoint: string, status = "IN_ORBIT") => ship(symbol, "X1-A", { waypoint, status });
  const FLEET2 = [
    at("S-1", "X1-A-H1"),
    at("S-2", "X1-A-H1", "DOCKED"),
    at("S-3", "X1-A-H2"),
    // under way to H1: nav.waypointSymbol is its destination, but it is not at H1
    ship("S-4", "X1-A", { waypoint: "X1-A-H1", status: "IN_TRANSIT", destination: "X1-A-H1" }),
  ];
  const tasks = new Map<string, TaskRead>([["S-3", task("contract")]]);

  it("lists only the ships docked or in orbit at the waypoint, ANDed with kind and system", () => {
    expect(fleetView(FLEET2, tasks, { ...all, waypoint: "X1-A-H1" }).rows.map((r) => r.symbol)).toEqual(["S-1", "S-2"]);
    expect(fleetView(FLEET2, tasks, { kind: "contract", system: ALL, waypoint: "X1-A-H1" }).rows).toEqual([]);
  });

  it("leaves the fleet-wide counts alone and reports the waypoint applied", () => {
    const v = fleetView(FLEET2, tasks, { ...all, waypoint: "X1-A-H1" });
    expect(v.total).toBe(4);
    expect(v.waypoint).toBe("X1-A-H1");
  });

  it("always applies a waypoint, even with no ship at it: no rows, not the fleet", () => {
    const v = fleetView(FLEET2, tasks, { ...all, waypoint: "X1-A-Z9" });
    expect(v.waypoint).toBe("X1-A-Z9");
    expect(v.waypointShips).toBe(0);
    expect(v.rows).toEqual([]);
    expect(v.total).toBe(4);
  });

  it("does not count a ship with an empty waypoint symbol as parked anywhere", () => {
    const v = fleetView([ship("S-1", "X1-A", { waypoint: "", status: "IN_ORBIT" })], tasks, { ...all, waypoint: "" });
    expect(v.rows).toEqual([]);
  });
});

describe("fleetView kind of a ship", () => {
  const one = (read: TaskRead | "missing") =>
    fleetView([ship("S-1", "X1-A")], read === "missing" ? new Map() : new Map([["S-1", read]]), all).rows[0];

  it("null is no task, undefined or a missing read is unknown", () => {
    expect(one(null)).toMatchObject({ kind: "none", phase: null });
    expect(one(undefined)).toMatchObject({ kind: "unknown", phase: null });
    expect(one("missing")).toMatchObject({ kind: "unknown", phase: null });
  });

  it("a task keeps its kind even with asteroidWaypoint null", () => {
    expect(one(task("mining", "TRAVEL_TO_ASTEROID", null))).toMatchObject({ kind: "mining", phase: "travel to asteroid" });
  });
});

describe("fleetView manual and idle rows (meta#191)", () => {
  const row = (extra: Partial<ShipTask>) =>
    ({ taskKind: "mining", phase: "TRAVEL_TO_ASTEROID", asteroidWaypoint: "X1-A-F1", contractId: null, manual: false, ...extra }) as ShipTask;
  const one = (read: TaskRead) => fleetView([ship("S-1", "X1-A")], new Map([["S-1", read]]), all).rows[0];

  it("a manual ship is Manual first, whatever its row holds, and shows no task phase", () => {
    expect(one(row({ manual: true }))).toMatchObject({ kind: "manual", phase: null });
    expect(one(row({ manual: true, asteroidWaypoint: null }))).toMatchObject({ kind: "manual", phase: null });
  });

  it("an idle row (no asteroid, no contract) is no task, not the kind its last task left", () => {
    expect(one(row({ asteroidWaypoint: null, contractId: null }))).toMatchObject({ kind: "none", phase: null });
    expect(one(row({ asteroidWaypoint: null, contractId: "C-1", taskKind: "contract" }))).toMatchObject({ kind: "contract" });
  });

  it("counts Manual among the kinds, after Scout", () => {
    const view = fleetView(FLEET, new Map([...TASKS, ["S-2", row({ manual: true })]]), all);
    expect(view.kinds.map((k) => [k.value, k.count])).toEqual([["mining", 1], ["contract", 1], ["scout", 1], ["manual", 1], ["none", 1], ["unknown", 2]]);
    expect(fleetView(FLEET, new Map([...TASKS, ["S-2", row({ manual: true })]]), { ...all, kind: "manual" }).rows.map((r) => r.symbol)).toEqual(["S-2"]);
  });

  it("is tan: the one --kind-manual token is --lcars-tan, and every kind class reads it", () => {
    expect(themeCss).toMatch(/--kind-manual:\s*var\(--lcars-tan\)/);
    for (const [css, cls] of [
      [kindDotCss, ".lcars-kind-dot--manual"],
      [activityCss, ".lcars-overview-activity__seg--manual"],
      [panelsCss, ".lcars-system__kind--manual"],
    ] as const) {
      expect(css, cls).toMatch(new RegExp(`${cls.replaceAll(".", "\\.")}\\s*\\{[^}]*var\\(--kind-manual\\)`));
    }
  });
});

describe("fleetView order", () => {
  it("lists ships without a task first, then the rest, each in numeric symbol order", () => {
    const ships = [ship("A-10", "X1-A"), ship("A-2", "X1-A"), ship("A-1", "X1-A"), ship("A-20", "X1-A"), ship("A-3", "X1-A")];
    const tasks = new Map<string, TaskRead>([
      ["A-10", task("mining")],
      ["A-2", null],
      ["A-1", task("scout")],
      ["A-20", null],
      ["A-3", null],
    ]);
    expect(fleetView(ships, tasks, all).rows.map((r) => r.symbol)).toEqual(["A-2", "A-3", "A-20", "A-1", "A-10"]);
  });
});

describe("whereOf", () => {
  it("is the waypoint, or the destination with an arrow while the ship is under way", () => {
    expect(whereOf(ship("A-1", "X1-A", { waypoint: "X1-A-C3", destination: "X1-B-D4" }))).toBe("X1-A-C3");
    expect(whereOf(ship("A-2", "X1-A", { status: "IN_ORBIT", waypoint: "X1-A-C3" }))).toBe("X1-A-C3");
    expect(whereOf(ship("A-3", "X1-A", { status: "IN_TRANSIT", waypoint: "X1-A-C3", destination: "X1-B-D4" }))).toBe("→ X1-B-D4");
  });
});

describe("fleetView row fields", () => {
  it("shows the waypoint, or the destination while in transit", () => {
    const rows = fleetView(
      [
        ship("A-1", "X1-A", { waypoint: "X1-A-C3" }),
        ship("A-2", "X1-A", { status: "IN_TRANSIT", waypoint: "X1-A-C3", destination: "X1-B-D4" }),
      ],
      new Map(),
      all,
    ).rows;
    expect(rows.map((r) => r.where)).toEqual(["X1-A-C3", "→ X1-B-D4"]);
    expect(rows.map((r) => r.status)).toEqual(["DOCKED", "IN_TRANSIT"]);
  });

  it("gives gauge fractions, and null for a capacity of 0", () => {
    const [r] = fleetView([ship("A-1", "X1-A", { fuel: [25, 100], cargo: [10, 40] })], new Map(), all).rows;
    expect(r?.fuel).toEqual({ current: 25, capacity: 100, fraction: 0.25 });
    expect(r?.cargo).toEqual({ current: 10, capacity: 40, fraction: 0.25 });
    const [probe] = fleetView([ship("P-1", "X1-A", { fuel: [0, 0], cargo: [0, 0] })], new Map(), all).rows;
    expect(probe?.fuel.fraction).toBeNull();
    expect(probe?.cargo.fraction).toBeNull();
  });
});

describe("pinWords (meta#355)", () => {
  const noMount = [{ kind: "mining", reason: "cannot mine: no mining mount" }] as const;
  it("is today's text with no unable entry for the pinned kind", () => {
    expect(pinWords("mining", false, [])).toBe("Pinned to Mining");
    expect(pinWords("mining", true, [])).toBe("Pinned to Mining (applies after back to autopilot)");
    expect(pinWords("mining", false, [{ kind: "scout", reason: "cannot scout: no sensors" }])).toBe("Pinned to Mining");
  });
  it("names why the ship cannot do the pinned kind, in the Evaluate row's words", () => {
    expect(pinWords("mining", false, noMount)).toBe("Pinned to mining, cannot mine: no mining mount");
    expect(pinWords("mining", true, noMount)).toBe("Pinned to mining, cannot mine: no mining mount (applies after back to autopilot)");
  });
  it("carries unable from a pinned task read onto the row, and nothing for an unpinned one", () => {
    const pinned = { ...task("mining"), pinnedKind: "mining", unable: noMount } as unknown as ShipTask;
    const free = { ...task("mining"), pinnedKind: null, unable: noMount } as unknown as ShipTask;
    const rows = fleetView([ship("A-1", "X1-A"), ship("A-2", "X1-A")], new Map<string, TaskRead>([["A-1", pinned], ["A-2", free]]), all).rows;
    expect(rows.find((r) => r.symbol === "A-1")?.unable).toEqual(noMount);
    expect(rows.find((r) => r.symbol === "A-2")?.unable).toEqual([]);
  });
});

describe("failureCountOf (meta#405)", () => {
  it("sums both counts, and is not above 0 without a read, a row or the fields", () => {
    expect(failureCountOf({ failureCount: 2, unrelatedFailureCount: 1 } as TaskRead)).toBe(3);
    expect(failureCountOf(undefined)).toBe(0);
    expect(failureCountOf(null)).toBe(0);
    expect(failureCountOf({} as TaskRead) > 0).toBe(false);
  });
});

describe("the words of the selling phases (meta#452)", () => {
  const row = (phase: string) => ({ taskKind: "contract", phase, asteroidWaypoint: null, contractId: "c-1", manual: false }) as unknown as ShipTask;

  it("says the ship flies to sell what it carries, then sells it", () => {
    expect(phaseOf(row("CONTRACT_TRAVEL_TO_SELL"))).toBe("flying to sell its cargo");
    expect(phaseOf(row("CONTRACT_SELL"))).toBe("selling its cargo");
    expect(phaseOf(row("CONTRACT_DELIVER"))).toBe("contract deliver");
  });
});
