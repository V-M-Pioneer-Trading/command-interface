import type { Routine, ShipTask } from "../../api/automationService";
import type { TaskRead } from "../../hooks/queries";
import { kindOf } from "../fleet/fleetView";
import { readRoutine, stepsOf, type RoutineNode, type RoutineStep } from "./readRoutine";

export type RoutineView =
  | { type: "note"; text: string }
  | { type: "steps"; task: ShipTask; nodes: RoutineNode[]; current: RoutineStep };

const MANUAL_NOTE =
  "No routine: taking a ship ends its task. Back to autopilot returns it to the planner, which may give it a task; until then it has none.";

/**
 * What stands where a ship's phase stood. `null`: show today's kind and phase words, because a read is unanswered, the
 * service has no routines read, or the routine or the phase cannot be placed. Only the step the phase names now is
 * marked; a ship may go back without a decision saying so, so no step is ever "done".
 */
export function routineView(routines: readonly Routine[] | null | undefined, read: TaskRead): RoutineView | null {
  if (!routines || read === undefined) return null;
  const kind = kindOf(read);
  if (kind === "manual") return { type: "note", text: MANUAL_NOTE };
  if (read === null || kind === "none") return { type: "note", text: "No task" };
  const routine = routines.find((r) => r.kind === read.taskKind);
  const nodes = routine ? readRoutine(routine) : null;
  const current = nodes && stepsOf(nodes).find((s) => s.name === read.phase);
  return nodes && current ? { type: "steps", task: read, nodes, current } : null;
}
