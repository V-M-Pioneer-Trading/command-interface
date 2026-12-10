/** A course drawn for a picked ship: where it goes, and the waypoint it was at when the course was set. */
export interface Course {
  to: string;
  from: string;
}

/**
 * What the System map has picked: a ship (with a course once a waypoint was clicked), a waypoint, or nothing. The
 * right panel is a function of this; it lives in the section (not in the hash, not in `SelectionContext`).
 */
export type Pick = { kind: "ship"; symbol: string; course: Course | null } | { kind: "waypoint"; symbol: string } | null;

/** What a click on the map or on a panel row names; `null` is empty map. */
export type Hit = { kind: "ship" | "waypoint"; symbol: string } | null;

/**
 * The pick after a hit, the same rule for the map and for panel rows:
 * - empty map clears everything (the pick and its course);
 * - a ship picks that ship with no course (the picked ship again keeps its course);
 * - a waypoint with a ship picked sets (or replaces) that ship's course, whatever the waypoint is;
 * - a waypoint with no ship picked picks the waypoint.
 * `waypointOf` names the waypoint a ship is at; a ship it does not know gets no course.
 */
export function nextPick(pick: Pick, hit: Hit, waypointOf: (shipSymbol: string) => string | undefined): Pick {
  if (hit === null) return null;
  if (hit.kind === "ship") {
    return pick?.kind === "ship" && pick.symbol === hit.symbol ? pick : { kind: "ship", symbol: hit.symbol, course: null };
  }
  if (pick?.kind === "ship") {
    const from = waypointOf(pick.symbol);
    return { kind: "ship", symbol: pick.symbol, course: from === undefined ? null : { to: hit.symbol, from } };
  }
  return { kind: "waypoint", symbol: hit.symbol };
}

/** "Send a ship here": the state of picking that ship and then clicking that waypoint. */
export function sendShipTo(
  pick: Pick,
  shipSymbol: string,
  waypointSymbol: string,
  waypointOf: (shipSymbol: string) => string | undefined,
): Pick {
  return nextPick(nextPick(pick, { kind: "ship", symbol: shipSymbol }, waypointOf), { kind: "waypoint", symbol: waypointSymbol }, waypointOf);
}

/**
 * The course that still stands: it ends once its ship is under way, or no longer at the waypoint it was set from
 * (a ship that flew and came back does not get its old course back; the caller clears it when this returns null).
 * A dock or orbit change keeps it: the course of a docked ship waits for "Put the ship in orbit first".
 */
export function standingCourse(
  pick: Pick,
  ship: { nav: { status: string; waypointSymbol: string } } | undefined,
): Course | null {
  if (pick?.kind !== "ship" || pick.course === null || ship === undefined) return null;
  return ship.nav.status !== "IN_TRANSIT" && ship.nav.waypointSymbol === pick.course.from ? pick.course : null;
}
