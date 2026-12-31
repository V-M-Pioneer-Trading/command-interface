import { useCallback, useEffect, useMemo, useState } from "react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import type { TaskRead } from "../../hooks/queries";
import { useConstructionSites } from "../../hooks/useConstructionSites";
import { useShipActions } from "../../hooks/useShipActions";
import { JoinedToggles } from "../common/JoinedButtons";
import type { QueryStateSource } from "../common/QueryState";
import { kindOf } from "../fleet/fleetView";
import { PlaceCard } from "../map/PlaceCard";
import { SystemCanvas } from "../map/SystemCanvas";
import { typeCounts, type HelmRow } from "../ship/helmRows";
import { nextPick, sendShipTo, standingCourse, type Hit, type Pick } from "../system/pick";
import { ShipPanel } from "../system/ShipPanel";
import { WaypointPanel } from "../system/WaypointPanel";
import { PlaceToolLayer } from "./PlaceToolLayer";
import type { PlaceTool } from "./placeTool";
import { SidePanel, type Tab } from "./SidePanel";

const NO_HIDDEN: ReadonlySet<string> = new Set();
const NO_SHIPS: Ship[] = [];

/** What the map says over its top-right corner, from the pick. */
function hintFor(pick: Pick, ship: Ship | undefined, courseDrawn: boolean, panelHidden: boolean): string {
  if (pick === null) return "Click a ship or a place";
  if (pick.kind === "waypoint") return "Click the empty map to deselect";
  if (ship?.nav.status === "IN_TRANSIT") return `${pick.symbol} is under way`;
  return courseDrawn ? (panelHidden ? "Course drawn · show the panel to confirm" : "Course drawn · confirm on the right") : `Now click a place to plot a course for ${pick.symbol}`;
}

/**
 * The map of one system with its right panel (the panel in its three states: nothing picked, a ship, a waypoint),
 * for a system whose waypoints are known. It holds the pick (`useState`; the pure `nextPick` is the one rule for a map
 * hit and a row of any list), the hidden types and the one `useShipActions` of the picked ship. The section keys it by
 * the system's symbol, so a different system drops the pick and the filters. Nothing here sends a request until
 * "Fly there". The map and the two columns around it are the section's grid cells: this returns both, in place, so the
 * canvas is the same element whether the panel shows or not. `openingShip` is only the start value of the pick.
 */
export function MapScreen({
  symbol,
  waypoints,
  rows,
  ships,
  shipsView,
  shipsError,
  tasks,
  tab,
  onTab,
  panelHidden,
  onBackToGalaxy,
  openingShip,
  openingPlace,
  onShipOpened,
  starType,
}: {
  symbol: string;
  waypoints: readonly Waypoint[];
  rows: readonly HelmRow[];
  /** This system's ships, `undefined` until the ships read answered. */
  ships: readonly Ship[] | undefined;
  shipsView: QueryStateSource<readonly Ship[]>;
  /** Why the map has no ships when the ships read failed with no data. */
  shipsError: string | null;
  tasks: ReadonlyMap<string, TaskRead>;
  tab: Tab;
  onTab: (tab: Tab) => void;
  panelHidden: boolean;
  /** A zoom-out past the fitted view leaves for the galaxy level. */
  onBackToGalaxy: () => void;
  /** The ship a system link names, picked when the map opens. */
  openingShip?: string | undefined;
  /** The waypoint a place link names (meta#521), picked likewise. */
  openingPlace?: string | undefined;
  onShipOpened: () => void;
  /** The system's type from the known-systems list; `undefined` until read. */
  starType: string | null | undefined;
}) {
  const kindOfShip = useCallback((shipSymbol: string) => kindOf(tasks.get(shipSymbol)), [tasks]);
  const isManual = useCallback((shipSymbol: string) => kindOf(tasks.get(shipSymbol)) === "manual", [tasks]);

  const [pick, setPick] = useState<Pick>(() => {
    if (openingPlace !== undefined) return { kind: "waypoint", symbol: openingPlace };
    return openingShip === undefined ? null : { kind: "ship", symbol: openingShip, course: null };
  });
  const linked = openingShip ?? openingPlace;
  useEffect(() => {
    if (linked !== undefined) onShipOpened();
  }, [linked, onShipOpened]);
  // The sites of the waypoints under construction: a finished one is drawn and listed as a normal waypoint.
  const construction = useConstructionSites(waypoints);
  // The middle's tool belongs to one pick: `symbol` is the place it was chosen for, `yard` that its Shipyard row was opened.
  const [placeTool, setPlaceTool] = useState<{ symbol: string | null; tool: PlaceTool; yard: boolean }>({ symbol: null, tool: "map", yard: false });
  // Types hidden on the map. Filters draw the map only: the lists keep their rows, and a pick survives its type being hidden.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(NO_HIDDEN);

  const shipOf = (shipSymbol: string) => ships?.find((s) => s.symbol === shipSymbol);
  const waypointOf = (shipSymbol: string) => shipOf(shipSymbol)?.nav.waypointSymbol;
  const pickedShip = pick?.kind === "ship" ? shipOf(pick.symbol) : undefined;
  const pickedWaypoint = pick?.kind === "waypoint" ? waypoints.find((w) => w.symbol === pick.symbol) : undefined;
  const actions = useShipActions(pickedShip?.symbol ?? null);
  const course = standingCourse(pick, pickedShip);

  // Every new pick starts on Map. Settled while rendering, never in an effect: one render of the Market tool for the new
  // pick would send its read on the pick. The tool is derived (map unless it was chosen for this pick, and never with the
  // panel hidden, where the tools unmount as today's tabs did) in the same render that settles the state.
  const placeSymbol = pickedWaypoint?.symbol ?? null;
  const ownTool = placeTool.symbol === placeSymbol && !panelHidden;
  const tool: PlaceTool = ownTool ? placeTool.tool : "map";
  const yardOpened = ownTool && placeTool.yard;
  if (placeTool.symbol !== placeSymbol || (panelHidden && (placeTool.tool !== "map" || placeTool.yard))) {
    setPlaceTool({ symbol: placeSymbol, tool: "map", yard: false });
  }
  const chooseTool = (next: PlaceTool) => { setPlaceTool((t) => ({ ...t, tool: next, yard: t.yard || next === "shipyard" })); };

  // Settled while rendering (React re-renders at once, before anything is painted): a ship that left the fleet drops the
  // pick, and a course that ended (the ship is under way, or elsewhere) is dropped for good, so a ship that comes back
  // to where it was does not get it back.
  if (pick?.kind === "ship") {
    if (ships !== undefined && !pickedShip) setPick(null);
    else if (pick.course !== null && course === null) setPick({ ...pick, course: null });
  }

  const choose = (hit: Hit) => { setPick((p) => nextPick(p, hit, waypointOf)); };

  const types = useMemo(() => typeCounts(rows), [rows]);
  const toggle = (type: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (!next.delete(type)) next.add(type);
      return next;
    });
  };

  const pickable = useMemo(
    () => ({ ships: new Set((ships ?? NO_SHIPS).map((s) => s.symbol)), waypoints: new Set(waypoints.map((w) => w.symbol)) }),
    [ships, waypoints],
  );

  let aside;
  if (pickedShip) {
    aside = (
      <ShipPanel
        ship={pickedShip}
        read={tasks.get(pickedShip.symbol)}
        course={course}
        waypoints={waypoints}
        actions={actions}
        onCancel={() => { setPick((p) => (p?.kind === "ship" ? { ...p, course: null } : p)); }}
        onDeselect={() => { setPick(null); }}
      />
    );
  } else if (pickedWaypoint) {
    aside = (
      <WaypointPanel
        systemSymbol={symbol}
        waypoint={pickedWaypoint}
        waypoints={waypoints}
        site={construction.sites.get(pickedWaypoint.symbol)}
        ships={shipsView}
        tool={tool}
        onTool={chooseTool}
        onPickWaypoint={(s) => { choose({ kind: "waypoint", symbol: s }); }}
        onSend={(shipSymbol) => { setPick((p) => sendShipTo(p, shipSymbol, pickedWaypoint.symbol, waypointOf)); }}
        onDeselect={() => { setPick(null); }}
      />
    );
  } else {
    aside = (
      <SidePanel
        tab={tab}
        onTab={onTab}
        systemSymbol={symbol}
        lists={{ kind: "ready", ships: shipsView, tasks, rows, marks: construction.marks }}
        pickable={pickable}
        onPick={choose}
      />
    );
  }

  return (
    <div className={`lcars-overview__body${panelHidden ? " lcars-overview__body--full" : ""}`}>
      <div className="lcars-overview__map">
        <SystemCanvas
          starType={starType}
          waypoints={construction.waypoints}
          construction={construction.marks}
          ships={ships ?? NO_SHIPS}
          marks={{
            ship: pickedShip?.symbol ?? null,
            waypoint: pickedWaypoint?.symbol ?? null,
            destination: course?.to ?? null,
          }}
          onPick={choose}
          kindOf={kindOfShip}
          manual={isManual}
          hiddenTypes={hidden}
          {...(panelHidden && pickedWaypoint ? { card: { symbol: pickedWaypoint.symbol, children: <PlaceCard waypoint={pickedWaypoint} distance={undefined} /> } } : {})}
          onZoomOutPastFit={onBackToGalaxy}
          overlay={
            <>
              <span className="lcars-overview__hint">{hintFor(pick, pickedShip, course !== null, panelHidden)}</span>
              {shipsError !== null && <span className="lcars-overview__ships-note">Ships not shown: {shipsError}</span>}
            </>
          }
          bar={
            <JoinedToggles
              label="Show on map"
              accent="blue"
              items={types.map((t) => ({
                key: t.type,
                label: `${t.type.replaceAll("_", " ")} ${String(t.count)}`,
                pressed: !hidden.has(t.type),
              }))}
              onToggle={toggle}
            />
          }
        />
        {pickedWaypoint && !panelHidden && (
          <PlaceToolLayer key={pickedWaypoint.symbol} waypoint={pickedWaypoint} waypoints={waypoints} ships={ships} tool={tool} yardOpened={yardOpened} />
        )}
      </div>
      {!panelHidden && <aside className="lcars-overview__aside">{aside}</aside>}
    </div>
  );
}
