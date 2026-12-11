import { useMemo } from "react";
import { useSystemWaypointsQuery } from "../../hooks/queries";
import { QueryState } from "../common/QueryState";
import { dataOnly } from "./dataOnly";
import { useAnimationClock } from "../../hooks/useAnimationClock";
import { buildSystemLayout, placeShips, remainingFlight, type LayoutNode } from "../../map/systemLayout";
import { arrangeShips } from "../../map/shipCrowds";
import { waypointBaseSize } from "../../map/sprites/registry";
import { mapSpriteIds } from "../../map/spriteIds";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { SpriteDefs } from "../map/SpriteDefs";
import { OrbitRingLayer } from "../map/layers/OrbitRingLayer";
import { TransitPathLayer, type Transit } from "../map/layers/TransitPathLayer";
import { WaypointLayer } from "../map/layers/WaypointLayer";
import { ShipLayer } from "../map/layers/ShipLayer";
import { LabelLayer } from "../map/layers/LabelLayer";
import "../map/SystemCanvas.css";

// A fixed drawing size: the svg scales to its column through the viewBox, and nothing here needs a measured size.
const WIDTH = 320;
const HEIGHT = 260;
const FIT_PADDING = 24;
const NO_WAYPOINTS: Waypoint[] = [];
const NO_LABELS: LayoutNode[] = [];

const bodyRadius = (node: { type: string }) => waypointBaseSize(node.type) / 2;

/** A small, read-only map of the ship's system with the ship marked. Not `SystemCanvas`: no selection, zoom or measured size. */
export function ShipMiniMap({ ship }: { ship: Ship }) {
  const query = useSystemWaypointsQuery(ship.nav.systemSymbol);
  const waypoints = query.data?.data ?? NO_WAYPOINTS;
  const inTransit = ship.nav.status === "IN_TRANSIT";
  const now = useAnimationClock(inTransit);

  const layout = useMemo(
    () => buildSystemLayout(waypoints, { width: WIDTH, height: HEIGHT, padding: FIT_PADDING }, { bodyRadius }),
    [waypoints],
  );
  const placedRaw = useMemo(() => placeShips([ship], layout.index, now, { bodyRadius }), [ship, layout, now]);
  // One ship is never a crowd: it is drawn as placed, named in full.
  const placed = useMemo(
    () => arrangeShips(placedRaw, layout.index, { scale: 1, picked: null }).ships,
    [placedRaw, layout],
  );
  const transits = useMemo(
    () =>
      placedRaw.flatMap(({ ship: s, pos }): Transit[] => {
        const flight = remainingFlight(s, pos, layout.index);
        return flight ? [{ key: s.symbol, ...flight }] : [];
      }),
    [placedRaw, layout],
  );
  const spriteIds = useMemo(() => mapSpriteIds(layout.nodes, [ship]), [layout, ship]);

  return (
    <QueryState query={dataOnly(query)} empty="Waypoints not loaded">
      {() =>
        waypoints.length === 0 ? (
          <p className="lcars-ship__hint">No waypoints known for {ship.nav.systemSymbol}.</p>
        ) : (
          <figure className="lcars-ship__minimap">
            <svg viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`} role="img" aria-label={`Map of ${ship.nav.systemSymbol}, ${ship.symbol} marked`}>
              <SpriteDefs ids={spriteIds} />
              <OrbitRingLayer rings={layout.rings} scale={1} activeSymbol={null} />
              <TransitPathLayer transits={transits} scale={1} />
              <WaypointLayer nodes={layout.nodes} scale={1} selectedSymbol={null} />
              <ShipLayer ships={placed} scale={1} selectedSymbol={ship.symbol} />
              {/* No waypoint labels: the map is too small to name every body. The ship's chip is part of the ship. */}
              <LabelLayer nodes={NO_LABELS} scale={1} hovered={null} selectedWaypoint={null} />
            </svg>
            <figcaption className="lcars-ship__legend">
              {ship.nav.systemSymbol} · <span className="lcars-ship__legend-ship">Ship</span>
            </figcaption>
          </figure>
        )
      }
    </QueryState>
  );
}
