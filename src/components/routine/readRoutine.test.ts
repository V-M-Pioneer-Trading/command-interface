import { describe, expect, it } from "vitest";
import type { RoutineStepData, TaskKind } from "../../api/automationService";
import { ROUTINES } from "../../testing/routines";
import type { TaskRead } from "../../hooks/queries";
import { readRoutine, type RoutineNode } from "./readRoutine";
import { routineView } from "./routineView";

const act = (name: string, then = "end"): RoutineStepData => ({ name, action: name.toLowerCase(), place: null, then });
const ask = (name: string, ...cases: [string | null, string][]): RoutineStepData => ({ name, cases: cases.map(([condition, then]) => ({ condition, then })) });
/** "A [x: B C]": a loop in brackets behind its condition. */
const shape = (nodes: readonly RoutineNode[]): string =>
  nodes.map((n) => ("step" in n ? n.step.name : `[${String(n.condition)}: ${shape(n.nodes)}]`)).join(" ");
const read = (...steps: RoutineStepData[]) => {
  const nodes = readRoutine({ kind: "k", steps });
  return nodes === null ? null : shape(nodes);
};

const routine = (kind: string) => {
  const found = ROUTINES.find((r) => r.kind === kind);
  if (!found) throw new Error(`no ${kind} routine`);
  return found;
};

describe("readRoutine", () => {
  it.each([
    ["mining", "TRAVEL_TO_ASTEROID [cargoFull: SURVEY EXTRACT] [holdEmpty: TRAVEL_TO_MARKET SELL]"],
    [
      "contract",
      "[noOtherGoods: CONTRACT_TRAVEL_TO_SELL CONTRACT_SELL] [contractDelivered: CONTRACT_TRAVEL_TO_MARKET CONTRACT_PURCHASE CONTRACT_TRAVEL_TO_DESTINATION CONTRACT_DELIVER] CONTRACT_FULFILL",
    ],
    ["scout", "SCOUT_TRAVEL SCOUT_REFRESH"],
  ])("reads the built-in %s routine", (kind, expected) => {
    expect(shape(readRoutine(routine(kind)) ?? [])).toBe(expected);
  });

  it("numbers the steps in order, decisions not counted", () => {
    const numbers: number[] = [];
    const walk = (nodes: readonly RoutineNode[]) => { nodes.forEach((n) => { if ("step" in n) numbers.push(n.step.number); else walk(n.nodes); }); };
    walk(readRoutine(routine("mining")) ?? []);
    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });

  it("nests a loop in a loop, also when both start at the same step", () => {
    expect(read(act("A"), act("B"), ask("in", ["x", "C"], [null, "B"]), act("C"), ask("out", ["y", "end"], [null, "A"]))).toBe("[y: A [x: B] C]");
    expect(read(act("A"), ask("in", ["x", "B"], [null, "A"]), act("B"), ask("out", ["y", "end"], [null, "A"]))).toBe("[y: [x: A] B]");
  });

  it("is no loop when the last case jumps forward, or back to nowhere", () => {
    expect(read(act("A"), ask("d", ["x", "B"], [null, "C"]), act("B"), act("C"))).toBe("A B C");
    expect(read(act("A"), ask("d", ["x", "end"], [null, "nowhere"]))).toBe("A");
  });

  it("keeps the steps after a loop that ends the cycle from a case", () => {
    expect(read(act("A"), ask("d", ["x", "end"], [null, "A"]), act("B"))).toBe("[x: A] B");
  });

  it("a loop back with no condition has none", () => {
    expect(read(act("A"), ask("d", [null, "A"]))).toBe("[null: A]");
  });

  it("cannot read loops that cross, or a routine with no step", () => {
    expect(read(act("A"), act("B"), ask("one", ["x", "C"], [null, "A"]), act("C"), ask("two", ["y", "end"], [null, "B"]))).toBeNull();
    expect(read()).toBeNull();
  });
});

describe("routineView", () => {
  const task = (kind: string, phase: string, more: object = {}) =>
    ({ shipSymbol: "S", taskKind: kind as TaskKind, phase, asteroidWaypoint: "X1-A-B1", contractId: null, manual: false, ...more }) as unknown as TaskRead;

  it("places the ship on the step of its phase", () => {
    expect(routineView(ROUTINES, task("mining", "EXTRACT"))).toMatchObject({ type: "steps", current: { name: "EXTRACT", action: "extract" } });
  });

  it.each([
    ["an unknown phase", ROUTINES, task("mining", "DRILL")],
    ["a routine it does not have", ROUTINES, task("construction", "EXTRACT")],
    ["an unanswered routines read", undefined, task("mining", "EXTRACT")],
    ["a service without the route", null, task("mining", "EXTRACT")],
    ["an unanswered task read", ROUTINES, undefined],
  ])("falls back on %s", (_name, routines, t) => {
    expect(routineView(routines, t)).toBeNull();
  });

  it("says a manual ship has no routine and an idle one no task", () => {
    expect(routineView(ROUTINES, task("mining", "EXTRACT", { manual: true }))).toMatchObject({ type: "note" });
    expect(routineView(ROUTINES, null)).toEqual({ type: "note", text: "No task" });
    expect(routineView(ROUTINES, task("mining", "EXTRACT", { asteroidWaypoint: null }))).toEqual({ type: "note", text: "No task" });
  });
});
