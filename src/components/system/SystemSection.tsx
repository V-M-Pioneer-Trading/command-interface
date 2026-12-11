import { useCallback, useMemo, useState } from "react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { useShipsQuery, useShipTaskReads, useSystemWaypointsQuery } from "../../hooks/queries";
import { useShipActions } from "../../hooks/useShipActions";
import { sectionHref, type Route } from "../../routing/route";
import { JoinedToggles } from "../common/JoinedButtons";
import { kindOf } from "../fleet/fleetView";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import { SystemCanvas, type CanvasPick } from "../map/SystemCanvas";
import { dataOnly } from "../ship/dataOnly";
import { helmRows, typeCounts } from "../ship/helmRows";
import { ListPanel, type Tab } from "./ListPanel";
import { nextPick, sendShipTo, standingCourse, type Hit, type Pick } from "./pick";
import { ShipPanel } from "./ShipPanel";
import { WaypointPanel } from "./WaypointPanel";
import "./SystemSection.css";

type SystemRoute = Extract<Route, { kind: "system" }>;

const NO_HIDDEN: ReadonlySet<string> = new Set();

function Strip({ symbol, children }: { symbol: string; children?: React.ReactNode }) {
  return (
    <header className="lcars-system__strip">
      <a className="lcars-system__back" href={sectionHref("overview")}>‹ Overview</a>
      <h2 className="lcars-system__title">{symbol}</h2>
      {children}
    </header>
  );
}

/** What the map says over its top-left corner, from the pick. */
function hintFor(pick: Pick, ship: Ship | undefined, courseDrawn: boolean): string {
  if (pick === null) return "Click a ship or a place";
  if (pick.kind === "waypoint") return "Click the empty map to deselect";
  if (ship?.nav.status === "IN_TRANSIT") return `${pick.symbol} is under way`;
  return courseDrawn ? "Course drawn · confirm on the right" : `Now click a place to plot a course for ${pick.symbol}`;
}

function SystemScreen({ symbol, waypoints }: { symbol: string; waypoints: readonly Waypoint[] }) {
  const shipsQuery = useShipsQuery();
  const fleet = shipsQuery.data;
  const ships = useMemo(() => fleet?.filter((s) => s.nav.systemSymbol === symbol), [fleet, symbol]);
  const tasks = useShipTaskReads(ships);
  const kindOfShip = useCallback((symbol: string) => kindOf(tasks.get(symbol)), [tasks]);

  const [pick, setPick] = useState<Pick>(null);
  const [tab, setTab] = useState<Tab>("ships");
  // Types hidden on the map. Filters draw the map only: the lists keep their rows, and a pick survives its type being hidden.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(NO_HIDDEN);

  const shipOf = (shipSymbol: string) => ships?.find((s) => s.symbol === shipSymbol);
  const waypointOf = (shipSymbol: string) => shipOf(shipSymbol)?.nav.waypointSymbol;
  const pickedShip = pick?.kind === "ship" ? shipOf(pick.symbol) : undefined;
  const pickedWaypoint = pick?.kind === "waypoint" ? waypoints.find((w) => w.symbol === pick.symbol) : undefined;
  const actions = useShipActions(pickedShip?.symbol ?? null);
  const course = standingCourse(pick, pickedShip);

  // Settled while rendering (React re-renders at once, before anything is painted): a ship that left the fleet drops the
  // pick, and a course that ended (the ship is under way, or elsewhere) is dropped for good, so a ship that comes back
  // to where it was does not get it back.
  if (pick?.kind === "ship") {
    if (ships !== undefined && !pickedShip) setPick(null);
    else if (pick.course !== null && course === null) setPick({ ...pick, course: null });
  }

  const choose = (hit: Hit) => { setPick((p) => nextPick(p, hit, waypointOf)); };
  const onMapPick = (hit: CanvasPick | null) => { choose(hit); };

  const rows = useMemo(() => helmRows(waypoints, "", false), [waypoints]);
  const types = useMemo(() => typeCounts(rows), [rows]);
  const toggle = (type: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (!next.delete(type)) next.add(type);
      return next;
    });
  };

  // The ships as a panel reads them: only this system's, and a list already on screen stays when a later poll fails.
  const shipsView: QueryStateSource<readonly Ship[]> = dataOnly({
    isLoading: shipsQuery.isLoading,
    isError: shipsQuery.isError,
    error: shipsQuery.error,
    data: ships,
  });

  const markets = rows.filter((r) => r.market).length;
  const yards = rows.filter((r) => r.shipyard).length;

  let panel;
  if (pickedShip) {
    panel = (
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
    panel = (
      <WaypointPanel
        systemSymbol={symbol}
        waypoint={pickedWaypoint}
        waypoints={waypoints}
        ships={shipsView}
        onPickWaypoint={(s) => { choose({ kind: "waypoint", symbol: s }); }}
        onSend={(shipSymbol) => { setPick((p) => sendShipTo(p, shipSymbol, pickedWaypoint.symbol, waypointOf)); }}
        onDeselect={() => { setPick(null); }}
      />
    );
  } else {
    panel = (
      <ListPanel
        systemSymbol={symbol}
        tab={tab}
        onTab={setTab}
        ships={shipsView}
        tasks={tasks}
        rows={rows}
        onPickShip={(s) => { choose({ kind: "ship", symbol: s }); }}
        onPickWaypoint={(s) => { choose({ kind: "waypoint", symbol: s }); }}
      />
    );
  }

  return (
    <>
      <Strip symbol={symbol}>
        <span className="lcars-system__count">Waypoints <b>{waypoints.length}</b></span>
        <span className="lcars-system__count">Markets <b>{markets}</b></span>
        <span className="lcars-system__count">Shipyards <b>{yards}</b></span>
        {ships !== undefined && <span className="lcars-system__count">Ships <b>{ships.length}</b></span>}
      </Strip>
      <div className="lcars-system__body">
        <div className="lcars-system__map">
          <SystemCanvas
            waypoints={waypoints}
            ships={ships ?? NO_SHIPS}
            marks={{
              ship: pickedShip?.symbol ?? null,
              waypoint: pickedWaypoint?.symbol ?? null,
              destination: course?.to ?? null,
            }}
            onPick={onMapPick}
            kindOf={kindOfShip}
            hiddenTypes={hidden}
            overlay={<span className="lcars-system__hint">{hintFor(pick, pickedShip, course !== null)}</span>}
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
        </div>
        <aside className="lcars-system__panel">{panel}</aside>
      </div>
    </>
  );
}

const NO_SHIPS: Ship[] = [];

/**
 * `#/system/<symbol>`: the map of one system with the right panel in its three states (nothing picked, a ship, a
 * waypoint). This part only decides which no-data answer to give (Loading…, the error, "No waypoints known for …");
 * a system with waypoints goes to `SystemScreen`, keyed by the symbol so a switch drops the pick and the filters.
 * Nothing here sends a request until "Fly there", and the pick lives in `SystemScreen`, not in the route.
 */
export function SystemSection({ symbol }: { symbol: SystemRoute["symbol"] }) {
  const query = useSystemWaypointsQuery(symbol);

  return (
    <div className="lcars-system">
      <QueryState
        query={dataOnly(query)}
        empty="No waypoints"
        notConfigured="No waypoints"
      >
        {(response) =>
          response.data.length === 0 ? (
            <>
              <Strip symbol={symbol} />
              <p className="lcars-system__note">No waypoints known for {symbol}</p>
            </>
          ) : (
            <SystemScreen key={symbol} symbol={symbol} waypoints={response.data} />
          )
        }
      </QueryState>
    </div>
  );
}
