import type { AutopilotSnapshot, ShipTask } from "../api/automationService";

/** Why a hand control is disabled while the autopilot owns the ship (meta#191). The one wording; the servers' 409 says its own. */
export const ON_AUTOPILOT_REASON = "On autopilot. Take manual control first";

/**
 * Whether the UI locks the hand controls of one ship: the autopilot may be sending orders to it. All of these hold:
 * the autopilot snapshot is answered, its mode is "live", its status is armed or paused, the ship's task read is
 * answered (`undefined` is not) and the ship is not manual. A ship with no row (`null`) is not manual, so it is locked.
 * An unanswered snapshot or task read is never a lock: the server (fleet-service, agent-service) decides.
 */
export function handLocked(snapshot: AutopilotSnapshot | undefined, task: ShipTask | null | undefined): boolean {
  if (snapshot === undefined || task === undefined) return false;
  return snapshot.mode === "live" && (snapshot.status === "armed" || snapshot.status === "paused") && task?.manual !== true;
}
