import type { Ship } from "../../api/agentService";
import { ALL, collator, fleetView, whereOf, type Count, type TaskRead, type WorkKind } from "../fleet/fleetView";

/** At most this many rows are listed; the header still counts every ship that qualifies. */
export const WORTH_A_LOOK_ROWS = 8;
/** Of the ships under way and not listed for another reason, this many (the longest under way) are listed. */
const IN_TRANSIT_ROWS = 3;

/** Why a ship is listed. A ship appears once, under the first reason that applies, in this order. */
export type LookReason =
  | { kind: "failures"; count: number }
  | { kind: "no-task" }
  | { kind: "in-transit"; since: string };

export interface LookRow {
  symbol: string;
  /** `whereOf` the ship: its waypoint, or "→ DEST". */
  where: string;
  reason: LookReason;
}

export interface ActivityView {
  /** The Fleet section's bar: fleet-wide counts per kind of work, only kinds with ships. */
  kinds: Count<WorkKind>[];
  /** Every ship of the read. */
  total: number;
  /** How many ships are worth a look, before the row cap. */
  qualifying: number;
  /** The first `WORTH_A_LOOK_ROWS` of them. */
  rows: LookRow[];
}

const byDeparture = (a: Ship, b: Ship) => departure(a) - departure(b) || collator.compare(a.symbol, b.symbol);
// A time that does not parse sorts last: it is not evidence of a long flight.
const departure = (ship: Ship): number => {
  const t = Date.parse(ship.nav.route.departureTime);
  return Number.isNaN(t) ? Infinity : t;
};

/**
 * The Overview's Activity tab from the ships and each ship's task read: the Fleet section's kinds, and the ships
 * worth a look. Each ship is listed once, under its first reason:
 * 1. its task read has `failureCount + unrelatedFailureCount` above 0 (the sum the autopilot's own check uses), most
 *    failures first, symbol order on ties;
 * 2. its task read is `null` (404: no task), in symbol order. A read that has not answered (`undefined`) is neither
 *    "no task" nor worth a look;
 * 3. of the ships under way and not listed yet, the three that left longest ago.
 */
export function activityView(ships: readonly Ship[], tasks: ReadonlyMap<string, TaskRead>): ActivityView {
  const listed = new Set<string>();
  const rows: LookRow[] = [];
  const add = (ship: Ship, reason: LookReason) => {
    listed.add(ship.symbol);
    rows.push({ symbol: ship.symbol, where: whereOf(ship), reason });
  };

  const failing: { ship: Ship; count: number }[] = [];
  for (const ship of ships) {
    const read = tasks.get(ship.symbol);
    const count = read ? read.failureCount + read.unrelatedFailureCount : 0;
    if (count > 0) failing.push({ ship, count });
  }
  failing.sort((a, b) => b.count - a.count || collator.compare(a.ship.symbol, b.ship.symbol));
  for (const { ship, count } of failing) add(ship, { kind: "failures", count });

  ships
    .filter((ship) => tasks.get(ship.symbol) === null && !listed.has(ship.symbol))
    .sort((a, b) => collator.compare(a.symbol, b.symbol))
    .forEach((ship) => { add(ship, { kind: "no-task" }); });

  ships
    .filter((ship) => ship.nav.status === "IN_TRANSIT" && !listed.has(ship.symbol))
    .sort(byDeparture)
    .slice(0, IN_TRANSIT_ROWS)
    .forEach((ship) => { add(ship, { kind: "in-transit", since: ship.nav.route.departureTime }); });

  return {
    kinds: fleetView(ships, tasks, { kind: ALL, system: ALL, waypoint: ALL }).kinds,
    total: ships.length,
    qualifying: rows.length,
    rows: rows.slice(0, WORTH_A_LOOK_ROWS),
  };
}
