import type { ReactNode } from "react";

/**
 * The section's grid when there is no map to draw: the map cell (the reason there is none), and the right panel unless
 * it is folded away, in which case the map cell takes the whole width. `MapScreen` draws the same grid around a map.
 */
export function MapBody({ panelHidden, map, aside }: { panelHidden: boolean; map: ReactNode; aside: ReactNode }) {
  return (
    <div className={`lcars-overview__body${panelHidden ? " lcars-overview__body--full" : ""}`}>
      <div className="lcars-overview__map">{map}</div>
      {!panelHidden && <aside className="lcars-overview__aside">{aside}</aside>}
    </div>
  );
}
