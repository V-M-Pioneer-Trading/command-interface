import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";

/** The eight hand actions of the second batch (meta#344). */
export type HandKind = "siphon" | "refine" | "scanSystems" | "scanWaypoints" | "scanShips" | "chart" | "repair" | "scrap";

export const HAND_COOLING_REASON = "The ship is cooling down";
export const NOT_IN_ORBIT_TO_SIPHON = "Orbit to siphon";
export const NO_GAS_PROCESSOR = "Needs a gas processor";
export const EMPTY_HOLD_TO_REFINE = "Nothing in the hold to refine";
export const IN_TRANSIT_TO_CHART = "Ship is in transit: it must be at a waypoint";
export const ALREADY_CHARTED = "Already charted";
export const NOT_DOCKED_AT_YARD = "Dock at a shipyard";
export const NO_SHIPYARD_HERE = "No shipyard here";

// Mount and module symbols as the game names them: the mounts have variants (`_I`, `_II`), matched by prefix; the gas processor is the exact `_I`.
const GAS_SIPHON = "MOUNT_GAS_SIPHON_";
const SENSOR_ARRAY = "MOUNT_SENSOR_ARRAY_";
const GAS_PROCESSOR = "MODULE_GAS_PROCESSOR_I";
const REFINERY = /^MODULE_.*REFINERY_/;

const hasMount = (ship: Ship, prefix: string): boolean => (ship.mounts ?? []).some((m) => m.symbol.startsWith(prefix));

/** Whether the control applies to this ship in principle (the mount or module is fitted); chart, repair and scrap apply to every ship. */
export function handDrawn(kind: HandKind, ship: Ship): boolean {
  switch (kind) {
    case "siphon":
      return hasMount(ship, GAS_SIPHON);
    case "refine":
      return (ship.modules ?? []).some((m) => REFINERY.test(m.symbol));
    case "scanSystems":
    case "scanWaypoints":
    case "scanShips":
      return hasMount(ship, SENSOR_ARRAY);
    case "chart":
    case "repair":
    case "scrap":
      return true;
  }
}

/**
 * Why a drawn control is disabled, or undefined. First match wins: `blocked` (the hand lock, scope and busy reasons, the
 * same text as every other hand action), then stored data only. Anything the stored data cannot tell (no waypoint row,
 * an uncharted one, a list not answered) leaves the control enabled: the game answers and its error shows.
 * `here` is the stored row of the ship's waypoint, or undefined when the list has not answered or has no such row.
 */
export function handReason(
  kind: HandKind,
  input: { blocked: string | null; ship: Ship; cooling: boolean; here: Waypoint | undefined },
): string | undefined {
  const { blocked, ship, cooling, here } = input;
  if (blocked !== null) return blocked;
  const status = ship.nav.status;
  switch (kind) {
    case "siphon":
      if (status !== "IN_ORBIT") return NOT_IN_ORBIT_TO_SIPHON;
      if (cooling) return HAND_COOLING_REASON;
      if (!(ship.modules ?? []).some((m) => m.symbol === GAS_PROCESSOR)) return NO_GAS_PROCESSOR;
      return undefined;
    case "refine":
      if (cooling) return HAND_COOLING_REASON;
      if (ship.cargo.units === 0) return EMPTY_HOLD_TO_REFINE;
      return undefined;
    case "scanSystems":
    case "scanWaypoints":
    case "scanShips":
      return cooling ? HAND_COOLING_REASON : undefined;
    case "chart":
      if (status === "IN_TRANSIT") return IN_TRANSIT_TO_CHART;
      // Only the `chart` object counts, never the absence of a trait (a scan row has no chart and may still be charted).
      if (here !== undefined && typeof here.chart === "object" && here.chart !== null) return ALREADY_CHARTED;
      return undefined;
    case "repair":
    case "scrap":
      if (status !== "DOCKED") return NOT_DOCKED_AT_YARD;
      if (here !== undefined && !here.traits.some((t) => t.symbol === "UNCHARTED" || t.symbol === "SHIPYARD")) return NO_SHIPYARD_HERE;
      return undefined;
  }
}
