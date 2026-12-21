import { describe, expect, it } from "vitest";
import type { Ship } from "../../api/agentService";
import type { ShipTask } from "../../api/automationService";
import { fleetView, ALL, type TaskRead } from "../fleet/fleetView";
import { WORTH_A_LOOK_ROWS, activityView } from "./activityView";

const ship = (symbol: string, over: { status?: string; waypoint?: string; destination?: string; departed?: string } = {}) =>
  ({
    symbol,
    nav: {
      systemSymbol: "X1-A",
      waypointSymbol: over.waypoint ?? "X1-A-A1",
      status: over.status ?? "DOCKED",
      route: { destination: { symbol: over.destination ?? "X1-A-B2" }, departureTime: over.departed ?? "2026-12-10T08:00:00Z" },
    },
    fuel: { current: 1, capacity: 1 },
    cargo: { units: 0, capacity: 1 },
  }) as Ship;
const underway = (symbol: string, departed: string) => ship(symbol, { status: "IN_TRANSIT", departed });

const task = (failureCount = 0, unrelatedFailureCount = 0, taskKind: ShipTask["taskKind"] = "mining") =>
  ({ taskKind, phase: "EXTRACT", failureCount, unrelatedFailureCount }) as ShipTask;

/** The spec-gate fixture (criterion 10): a task with failures, a task read of null, one of undefined, four in transit. */
const FLEET = [
  ship("S-FAIL"),
  ship("S-NONE"),
  ship("S-UNKNOWN"),
  underway("S-T1", "2026-12-10T07:00:00Z"),
  underway("S-T2", "2026-12-10T06:00:00Z"),
  underway("S-T3", "2026-12-10T05:00:00Z"),
  underway("S-T4", "2026-12-10T04:00:00Z"),
];
const TASKS = new Map<string, TaskRead>([
  ["S-FAIL", task(3)],
  ["S-NONE", null],
  ["S-UNKNOWN", undefined],
  ["S-T1", task()],
  ["S-T2", task()],
  ["S-T3", task()],
  ["S-T4", task()],
]);

describe("activityView worth a look", () => {
  it("lists the failing ship, the ship with no task, then the three that have been under way longest, each once", () => {
    const view = activityView(FLEET, TASKS);
    expect(view.rows.map((r) => [r.symbol, r.reason.kind])).toEqual([
      ["S-FAIL", "failures"],
      ["S-NONE", "no-task"],
      ["S-T4", "in-transit"],
      ["S-T3", "in-transit"],
      ["S-T2", "in-transit"],
    ]);
    expect(view.rows.some((r) => r.symbol === "S-UNKNOWN")).toBe(false);
    expect(view.rows.some((r) => r.symbol === "S-T1")).toBe(false);
    expect(view.qualifying).toBe(5);
    expect(view.total).toBe(7);
  });

  it("does not call an unanswered task read 'Idle pool': a ship under way is listed only as in transit, a docked one not at all", () => {
    const view = activityView([underway("S-1", "2026-12-10T01:00:00Z")], new Map([["S-1", undefined]]));
    // It is under way, so rule 3 can still list it: a missing read does not hide a long flight. It is not "no task".
    expect(view.rows).toEqual([{ symbol: "S-1", where: "→ X1-A-B2", reason: { kind: "in-transit", since: "2026-12-10T01:00:00Z" } }]);
    const docked = activityView([ship("S-2")], new Map([["S-2", undefined]]));
    expect(docked.rows).toEqual([]);
    expect(docked.qualifying).toBe(0);
  });

  it("counts failures and unrelated failures together, most first, symbol order on a tie", () => {
    const view = activityView(
      [ship("S-1"), ship("S-2"), ship("S-10"), ship("S-3")],
      new Map<string, TaskRead>([["S-1", task(1, 1)], ["S-2", task(0, 5)], ["S-10", task(2, 0)], ["S-3", task(0, 0)]]),
    );
    expect(view.rows.map((r) => [r.symbol, r.reason])).toEqual([
      ["S-2", { kind: "failures", count: 5 }],
      ["S-1", { kind: "failures", count: 2 }],
      ["S-10", { kind: "failures", count: 2 }],
    ]);
  });

  it("lists a failing ship under failures only, even when it has no task or is under way", () => {
    const fleet = [underway("S-1", "2026-12-10T01:00:00Z"), underway("S-2", "2026-12-10T02:00:00Z")];
    const view = activityView(fleet, new Map<string, TaskRead>([["S-1", task(1)], ["S-2", task()]]));
    expect(view.rows.map((r) => [r.symbol, r.reason.kind])).toEqual([["S-1", "failures"], ["S-2", "in-transit"]]);
  });

  it("takes the three longest-under-way ships that are not already listed", () => {
    // S-A is the longest under way but is listed for failures, so the three flights come from the rest.
    const fleet = [underway("S-A", "2026-12-10T01:00:00Z"), underway("S-B", "2026-12-10T02:00:00Z"), underway("S-C", "2026-12-10T03:00:00Z"), underway("S-D", "2026-12-10T04:00:00Z"), underway("S-E", "2026-12-10T05:00:00Z")];
    const view = activityView(fleet, new Map<string, TaskRead>([["S-A", task(1)]]));
    expect(view.rows.map((r) => r.symbol)).toEqual(["S-A", "S-B", "S-C", "S-D"]);
  });

  it("shows where each ship is, and a flight's departure", () => {
    const view = activityView([underway("S-1", "2026-12-10T01:00:00Z"), ship("S-2", { waypoint: "X1-A-C3" })], new Map<string, TaskRead>([["S-2", null]]));
    expect(view.rows).toEqual([
      { symbol: "S-2", where: "X1-A-C3", reason: { kind: "no-task" } },
      { symbol: "S-1", where: "→ X1-A-B2", reason: { kind: "in-transit", since: "2026-12-10T01:00:00Z" } },
    ]);
  });

  it("caps the rows at 8 but counts every ship that qualifies", () => {
    const fleet = Array.from({ length: 12 }, (_, i) => ship(`S-${String(i + 1)}`));
    const view = activityView(fleet, new Map<string, TaskRead>(fleet.map((s) => [s.symbol, null])));
    expect(view.rows).toHaveLength(WORTH_A_LOOK_ROWS);
    expect(view.rows.map((r) => r.symbol).slice(0, 3)).toEqual(["S-1", "S-2", "S-3"]);
    expect(view.qualifying).toBe(12);
    expect(view.total).toBe(12);
  });

  it("is empty for no ships", () => {
    expect(activityView([], new Map())).toEqual({ kinds: [], total: 0, qualifying: 0, rows: [] });
  });
});

describe("activityView kinds", () => {
  it("are the Fleet section's own counts, with an unanswered read kept apart from no task", () => {
    const view = activityView(FLEET, TASKS);
    expect(view.kinds).toEqual(fleetView(FLEET, TASKS, { kind: ALL, system: ALL, waypoint: ALL }).kinds);
    expect(view.kinds).toEqual([
      { value: "mining", count: 5 },
      { value: "none", count: 1 },
      { value: "unknown", count: 1 },
    ]);
  });
});
