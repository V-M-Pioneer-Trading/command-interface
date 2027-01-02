import type { AutopilotSnapshot, ShipTask } from "../../api/automationService";

/**
 * What a ship does while the autopilot is paused (meta#197, meta#345): "finishing action" (a wait the scheduler still
 * resolves) or "waiting" (nothing starts until Resume). The one rule for the Fleet list and the ship panel. `null`
 * unless the status read says `paused` and the task carries a `pauseState`, as the server only sets it while paused.
 */
export function pauseWords(snapshot: AutopilotSnapshot | undefined, task: ShipTask | null | undefined): string | null {
  if (snapshot?.status !== "paused") return null;
  switch (task?.pauseState) {
    case "finishing":
      return "finishing action";
    case "waiting":
      return "waiting";
    default:
      return null;
  }
}
