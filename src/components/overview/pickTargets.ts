import type { Hit } from "../system/pick";

/** The ships and waypoints of the system the map shows: the only ones a row of the lists can pick. */
export interface Pickable {
  ships: ReadonlySet<string>;
  waypoints: ReadonlySet<string>;
}

export const NOTHING_PICKABLE: Pickable = { ships: new Set(), waypoints: new Set() };

/** What a row picks: a ship or a waypoint, by symbol. */
export type RowTarget = NonNullable<Hit>;

/** Why a row picks nothing, for its `title`; `null` when it can pick. A ship of another system waits for the galaxy level (meta#201). */
export function whyNotPickable(target: RowTarget, pickable: Pickable): string | null {
  const known = target.kind === "ship" ? pickable.ships : pickable.waypoints;
  return known.has(target.symbol) ? null : `${target.symbol} is not in the system the map shows`;
}
