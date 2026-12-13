import type { Ship } from "../../api/agentService";

/** Why a ticked ship gets no course, or null when it is sent. `chosen` is the picked waypoint, or null before a pick. */
export function leftOutReason(ship: Ship, system: string, chosen: string | null, acting: ReadonlySet<string>): string | null {
  if (ship.nav.systemSymbol !== system) return "in another system";
  if (ship.nav.status === "IN_TRANSIT") return "in transit";
  if (chosen !== null && ship.nav.waypointSymbol === chosen) return `already at ${chosen}`;
  if (acting.has(ship.symbol)) return "an action is running";
  return null;
}
