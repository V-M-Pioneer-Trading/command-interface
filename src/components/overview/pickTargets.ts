import type { Hit } from "../system/pick";

/**
 * What a row of the lists can open. On a system's map: the ships and waypoints of the shown system (a row picks its
 * ship or waypoint). On the galaxy level (`galaxyPickable`): the ships and waypoints of a system the operator can open.
 * `why` words the reason for a row that cannot; the default is the system level's.
 */
export interface Pickable {
  ships: { has: (symbol: string) => boolean };
  waypoints: { has: (symbol: string) => boolean };
  why?: (target: RowTarget) => string;
}

export const NOTHING_PICKABLE: Pickable = { ships: new Set(), waypoints: new Set() };

/** What a row picks: a ship or a waypoint, by symbol. */
export type RowTarget = NonNullable<Hit>;

/** Why a row picks nothing, for its `title`; `null` when it can pick. */
export function whyNotPickable(target: RowTarget, pickable: Pickable): string | null {
  const known = target.kind === "ship" ? pickable.ships : pickable.waypoints;
  if (known.has(target.symbol)) return null;
  return pickable.why?.(target) ?? `${target.symbol} is not in the system the map shows`;
}

/**
 * The galaxy level's rows: a ship opens its system, a waypoint the system its symbol starts with, when that system
 * can be opened (`openable`: charted on the list, or answered by a read of its own). `systemOf` is the system a target
 * is in, `null` when it has none; a row whose system cannot be opened says "<system> is not charted yet".
 */
export function galaxyPickable(systemOf: (target: RowTarget) => string | null, openable: (system: string) => boolean): Pickable {
  const can = (target: RowTarget) => {
    const system = systemOf(target);
    return system !== null && openable(system);
  };
  return {
    ships: { has: (symbol) => can({ kind: "ship", symbol }) },
    waypoints: { has: (symbol) => can({ kind: "waypoint", symbol }) },
    why: (target) => `${systemOf(target) ?? target.symbol} is not charted yet`,
  };
}
