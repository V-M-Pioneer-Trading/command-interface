import { useMemo, useState, type ReactNode, useEffect } from "react";
import type { Ship } from "../../api/agentService";
import { NotStoredError } from "../../api/client";
import { useShipTaskReads, useSystemWaypointsQuery } from "../../hooks/queries";
import { navigateRoute, replaceRoute, type Route } from "../../routing/route";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { type QueryStateSource } from "../common/QueryState";
import { dataOnly } from "../ship/dataOnly";
import { helmRows } from "../ship/helmRows";
import type { Hit } from "../system/pick";
import { GalaxyScreen } from "./GalaxyScreen";
import { MapBody } from "./MapBody";
import { MapScreen } from "./MapScreen";
import { MapStrip, type GalaxyCounts, type SystemCounts } from "./MapStrip";
import { readPanelHidden, writePanelHidden } from "./panelHidden";
import { NOTHING_PICKABLE, galaxyPickable } from "./pickTargets";
import { SidePanel, type Tab } from "./SidePanel";
import { useConstructionProject } from "../../hooks/useConstructionProject";
import { ConstructionStrip } from "./ConstructionStrip";
import { useOverviewLevel } from "./useOverviewLevel";
import { lastShownSystem, markShownSystem } from "./startDecision";
import { systemTypeOf } from "../../map/sprites/stars";
import "./OverviewSection.css";

const OVERVIEW: Route = { kind: "section", section: "overview" };

/** The system a ship or a waypoint is in: the ship's own, or the one in the waypoint's symbol; null for a ship not in the fleet read. */
const systemOfHit = (fleet: readonly Ship[] | undefined, target: NonNullable<Hit>): string | null =>
  target.kind === "ship" ? (fleet?.find((s) => s.symbol === target.symbol)?.nav.systemSymbol ?? null) : systemSymbolFromWaypoint(target.symbol);

/**
 * The one map, at two levels: a system's map (`#/system/<symbol>`, `system` is the symbol) or the galaxy (`#/overview`
 * with `system` null) over the same strip and right panel; `SectionCell` renders this same element for both. Which
 * level shows, and the start decision, are `useOverviewLevel`'s.
 *
 * It owns the strip, the right panel's frame, the tab and the fold, and the no-data answers. A system with waypoints
 * goes to `MapScreen`, keyed by the symbol, so a different system drops the pick and the filters; the galaxy is
 * `GalaxyScreen`. The tab starts on Activity and goes back to it whenever the level or the shown system changes; the
 * fold is a module value (`panelHidden.ts`), so it outlives the section but not the page. `ship` is the one a system
 * link names (meta#405): the map of that system takes it as its first pick, the panel unfolds and the hash drops it.
 * `place` is the same for a waypoint (meta#521).
 */
export function OverviewSection({ system, ship, place }: { system: string | null; ship?: string | undefined; place?: string | undefined }) {
  const { shown, known, shipSystems, home, systemsQuery, shipsQuery, fleet, list } = useOverviewLevel(system);

  const openSystem = (symbol: string) => { navigateRoute({ kind: "system", symbol }); };
  const backToGalaxy = () => { navigateRoute(OVERVIEW); };

  const [tab, setTab] = useState<Tab>("activity");
  const [lastShown, setLastShown] = useState<string | null | undefined>(undefined);
  if (shown !== undefined && shown !== lastShown) {
    setLastShown(shown);
    if (lastShown !== undefined) setTab("activity");
  }
  useEffect(() => {
    if (shown) markShownSystem(shown);
  }, [shown]);
  const [panelHidden, setPanelHidden] = useState(readPanelHidden);
  // Whether the map has a pick: the panel shows then, and "Hide panel" is not offered (meta#587).
  const [picked, setPicked] = useState(false);
  const togglePanel = () => {
    writePanelHidden(!panelHidden);
    setPanelHidden(!panelHidden);
  };

  const waypointsQuery = useSystemWaypointsQuery(shown ?? null);
  const waypoints = waypointsQuery.data?.data;
  const rows = useMemo(() => (waypoints ? helmRows(waypoints, "", false) : []), [waypoints]);
  const tasks = useShipTaskReads(fleet);
  const ships = useMemo(() => (shown == null ? undefined : fleet?.filter((s) => s.nav.systemSymbol === shown)), [fleet, shown]);
  // The ships as a panel reads them: only this system's, and a list already on screen stays when a later poll fails.
  const shipsView: QueryStateSource<readonly Ship[]> = dataOnly({
    isLoading: shipsQuery.isLoading,
    isError: shipsQuery.isError,
    error: shipsQuery.error,
    data: ships,
  });

  const project = useConstructionProject(typeof shown === "string" ? shown : null);
  // A press of the strip block: it counts up, and the map drops its pick so the panel can show the tab.
  const [constructionAsked, setConstructionAsked] = useState(0);
  const openConstruction = () => {
    writePanelHidden(false);
    setPanelHidden(false);
    setTab("construction");
    setConstructionAsked((n) => n + 1);
  };

  const counts: SystemCounts | null =
    shown != null && waypoints !== undefined && waypoints.length > 0
      ? {
          waypoints: waypoints.length,
          markets: rows.filter((r) => r.market).length,
          shipyards: rows.filter((r) => r.shipyard).length,
          ships: ships?.length,
        }
      : null;
  const galaxy: GalaxyCounts | null =
    shown === null ? { systems: list?.length, withShips: fleet === undefined ? undefined : shipSystems.length } : null;

  // A row of Activity or Problems on the galaxy opens the system of its ship or waypoint, when that system is known.
  const galaxyRows = useMemo(() => galaxyPickable((target) => systemOfHit(fleet, target), (symbol) => known.has(symbol)), [fleet, known]);

  // The map of the linked system is up with its pick: show the panel, and leave the plain system in the hash.
  const shipOpened = () => {
    if (system === null) return;
    writePanelHidden(false);
    setPanelHidden(false);
    replaceRoute({ kind: "system", symbol: system });
  };

  let body: ReactNode;
  if (shown === null) {
    body = (
      <GalaxyScreen
        shown={lastShownSystem()}
        systems={systemsQuery}
        ships={fleet}
        tasks={tasks}
        home={home}
        tab={tab}
        onTab={setTab}
        panelHidden={panelHidden}
        pickable={galaxyRows}
        onOpen={openSystem}
        onPick={(hit) => {
          if (hit === null) return;
          const target = systemOfHit(fleet, hit);
          if (target && known.has(target)) openSystem(target);
        }}
      />
    );
  } else if (shown !== undefined && waypoints !== undefined && waypoints.length > 0) {
    body = (
      <MapScreen
        key={shown}
        symbol={shown}
        starType={systemTypeOf(systemsQuery.data?.data, shown)}
        waypoints={waypoints}
        rows={rows}
        ships={ships}
        shipsView={shipsView}
        shipsError={shipsQuery.isError && fleet === undefined ? shipsQuery.error.message : null}
        tasks={tasks}
        tab={tab}
        onTab={setTab}
        panelHidden={panelHidden}
        onPicked={setPicked}
        onBackToGalaxy={backToGalaxy}
        project={project}
        constructionAsked={constructionAsked}
        onOpenConstruction={openConstruction}
        openingShip={shown === system ? ship : undefined}
        openingPlace={shown === system ? place : undefined}
        onShipOpened={shipOpened}
      />
    );
  } else {
    // No map to draw: the map cell says why, and the panel keeps its Activity and Problems tabs (nothing on them is a pick).
    let note: ReactNode;
    let map: ReactNode;
    if (shown === undefined) {
      note = "Loading…";
      map = <p className="lcars-query-state">Loading…</p>;
    } else if (waypoints?.length === 0) {
      note = `No waypoints known for ${shown}`;
      map = <p className="lcars-query-state lcars-query-state--muted">{note}</p>;
    } else {
      const state = dataOnly(waypointsQuery);
      note = state.isLoading ? "Loading…" : state.isError ? (state.error?.message ?? "Request failed") : "No waypoints";
      map = <p className={`lcars-query-state${state.isError && !(state.error instanceof NotStoredError) ? " lcars-query-state--error" : ""}`}>{note}</p>;
    }
    body = (
      <MapBody
        panelHidden={panelHidden}
        map={map}
        aside={
          <SidePanel
            tab={tab}
            onTab={setTab}
            systemSymbol={shown ?? null}
            lists={{ kind: "note", note }}
            pickable={NOTHING_PICKABLE}
            onPick={() => undefined}
          />
        }
      />
    );
  }

  return (
    <div className="lcars-overview">
      <MapStrip
        symbol={shown ?? null}
        counts={counts}
        galaxy={galaxy}
        onBack={typeof shown === "string" ? backToGalaxy : null}
        panelHidden={panelHidden}
        canHide={!picked}
        onTogglePanel={togglePanel}
        construction={project && <ConstructionStrip view={project} onOpen={waypoints !== undefined && waypoints.length > 0 ? openConstruction : undefined} />}
      />
      {body}
    </div>
  );
}
