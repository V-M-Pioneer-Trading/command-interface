import type { Routine } from "../../api/automationService";

/** An action step of a routine, numbered in the order it is run. `name` is the phase of a ship's task. */
export interface RoutineStep {
  number: number;
  name: string;
  action: string;
  place: string | null;
}

/** A step, or a loop: the steps it goes round and the condition that ends it (null: none is named). */
export type RoutineNode = { step: RoutineStep } | { condition: string | null; nodes: RoutineNode[] };

interface Loop {
  start: number;
  end: number;
  condition: string | null;
}

/**
 * The one rule that reads a routine (meta#629, meta#630): a decision whose last case leads back to an earlier step is a
 * loop, and its first case names the condition that ends it. Every other decision draws nothing. `null`: no step, or
 * loops that cross, which have no frame to draw.
 */
export function readRoutine({ steps }: Routine): RoutineNode[] | null {
  const loops: Loop[] = [];
  steps.forEach((step, end) => {
    if (!("cases" in step)) return;
    const back = step.cases.at(-1)?.then;
    const start = steps.findIndex((s) => s.name === back);
    if (start < 0 || start >= end || !steps.slice(start, end).some((s) => "action" in s)) return;
    loops.push({ start, end, condition: step.cases[0]?.condition ?? null });
  });
  // Outer loops first where two start together.
  loops.sort((a, b) => a.start - b.start || b.end - a.end);

  const root: RoutineNode[] = [];
  const open: { end: number; nodes: RoutineNode[] }[] = [];
  const into = () => open.at(-1)?.nodes ?? root;
  let number = 0;
  for (const [index, step] of steps.entries()) {
    for (const loop of loops.filter((l) => l.start === index)) {
      const outer = open.at(-1);
      if (outer && loop.end > outer.end) return null;
      const nodes: RoutineNode[] = [];
      into().push({ condition: loop.condition, nodes });
      open.push({ end: loop.end, nodes });
    }
    if ("action" in step) {
      const { name, action, place } = step;
      number += 1;
      into().push({ step: { number, name, action, place } });
    }
    while (open.at(-1)?.end === index) open.pop();
  }
  return number === 0 ? null : root;
}

/** The steps of the tree in order. */
export const stepsOf = (nodes: readonly RoutineNode[]): RoutineStep[] => nodes.flatMap((n) => ("step" in n ? [n.step] : stepsOf(n.nodes)));
