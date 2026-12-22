import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { blockedCondition, firstUnmet, type Condition } from "./conditions";

/** The eight hand actions of the second batch (meta#344). */
export type HandKind = "siphon" | "refine" | "scanSystems" | "scanWaypoints" | "scanShips" | "chart" | "repair" | "scrap";

export const HAND_COOLING_REASON = "The ship is cooling down";
const NOT_COOLING_LABEL = "Not cooling down";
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

/** The inputs of `handConditions` and `handReason`. */
export interface HandInput {
  blocked: string | null;
  ship: Ship;
  cooling: boolean;
  here: Waypoint | undefined;
}

/**
 * The conditions of a hand action in the order its gate checks them: `blocked` first (the hand lock, scope and busy reasons,
 * the same text as every other hand action), then stored data only. Anything the stored data cannot tell (no waypoint row,
 * an uncharted one, a list not answered) counts as met: the game answers and its error shows. `here` is the stored row of
 * the ship's waypoint, or undefined when the list has not answered or has no such row. The mount or module being fitted is
 * not a condition here (`handDrawn`): the Work tool adds it in front.
 */
export function handConditions(kind: HandKind, input: HandInput): Condition[] {
  const { blocked, ship, cooling, here } = input;
  const status = ship.nav.status;
  const lead = blockedCondition(blocked);
  const notCooling: Condition = { reason: HAND_COOLING_REASON, label: NOT_COOLING_LABEL, met: !cooling };
  switch (kind) {
    case "siphon":
      return [
        ...lead,
        { reason: NOT_IN_ORBIT_TO_SIPHON, label: "In orbit", met: status === "IN_ORBIT", fix: status === "DOCKED" ? "orbit" : undefined },
        notCooling,
        { reason: NO_GAS_PROCESSOR, label: "Gas processor fitted", met: (ship.modules ?? []).some((m) => m.symbol === GAS_PROCESSOR), fix: "parts" },
      ];
    case "refine":
      return [...lead, notCooling, { reason: EMPTY_HOLD_TO_REFINE, label: "Something in the hold", met: ship.cargo.units !== 0 }];
    case "scanSystems":
    case "scanWaypoints":
    case "scanShips":
      return [...lead, notCooling];
    case "chart":
      return [
        ...lead,
        { reason: IN_TRANSIT_TO_CHART, label: "Not under way", met: status !== "IN_TRANSIT" },
        // Only the `chart` object counts, never the absence of a trait (a scan row has no chart and may still be charted).
        { reason: ALREADY_CHARTED, label: "Not charted yet", met: !(here !== undefined && typeof here.chart === "object" && here.chart !== null) },
      ];
    case "repair":
    case "scrap":
      return [
        ...lead,
        { reason: NOT_DOCKED_AT_YARD, label: "Docked", met: status === "DOCKED" },
        { reason: NO_SHIPYARD_HERE, label: "A shipyard here", met: !(here !== undefined && !here.traits.some((t) => t.symbol === "UNCHARTED" || t.symbol === "SHIPYARD")) },
      ];
  }
}

/** Why a drawn control is disabled, or undefined: the first unmet condition of `handConditions`. */
export function handReason(kind: HandKind, input: HandInput): string | undefined {
  return firstUnmet(handConditions(kind, input));
}

export const NOT_IN_ORBIT_TO_EXTRACT = "Orbit to extract";
export const NOT_IN_ORBIT_TO_SURVEY = "Orbit to survey";

/** Extract and survey (the Work tool's Mine and Survey jobs): `blocked`, in orbit, not cooling down; the game answers the rest. */
export function mineConditions(kind: "extract" | "survey", input: Pick<HandInput, "blocked" | "ship" | "cooling">): Condition[] {
  const { blocked, ship, cooling } = input;
  const status = ship.nav.status;
  return [
    ...blockedCondition(blocked),
    { reason: kind === "extract" ? NOT_IN_ORBIT_TO_EXTRACT : NOT_IN_ORBIT_TO_SURVEY, label: "In orbit", met: status === "IN_ORBIT", fix: status === "DOCKED" ? "orbit" : undefined },
    { reason: HAND_COOLING_REASON, label: NOT_COOLING_LABEL, met: !cooling },
  ];
}
