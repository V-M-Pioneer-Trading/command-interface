import { helmRows, type HelmWaypoint } from "../ship/helmRows";

/** The real distance in whole units between two waypoints of a system (`helmRows`' rounding), or null while either is not in the list. */
export function distanceUnits(waypoints: readonly HelmWaypoint[], from: string, to: string): number | null {
  return helmRows(waypoints, from, false).find((row) => row.symbol === to)?.distance ?? null;
}
