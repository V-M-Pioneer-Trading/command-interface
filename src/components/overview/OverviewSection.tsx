import { useMemo, useState, type ReactNode } from "react";
import type { Ship } from "../../api/agentService";
import { useAgentQuery, useShipsQuery, useShipTaskReads, useSystemWaypointsQuery } from "../../hooks/queries";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import { dataOnly } from "../ship/dataOnly";
import { helmRows } from "../ship/helmRows";
import { MapBody } from "./MapBody";
import { MapScreen } from "./MapScreen";
import { MapStrip, type SystemCounts } from "./MapStrip";
import { mapSystem } from "./mapSystem";
import { readPanelHidden, writePanelHidden } from "./panelHidden";
import { NOTHING_PICKABLE } from "./pickTargets";
import { SidePanel, type Tab } from "./SidePanel";
import "./OverviewSection.css";

/** A read that is no longer waiting for an answer: answered, failed, or never asked (signed out). */
const settled = (query: { status: string; fetchStatus: string }): boolean => query.status !== "pending" || query.fetchStatus === "idle";

/**
 * The one map. `#/overview` (`system` null) opens it on the system with the most of the operator's ships (`mapSystem`),
 * `#/system/<symbol>` on that system; `SectionCell` renders this same element for both, so the pick, the tab and the
 * filters survive a hash change between the two routes for the same system. It owns the strip, the right panel's frame,
 * the tab and the fold, and the no-data answers (Loading…, the error, "No waypoints known for …", no home system); a
 * system with waypoints goes to `MapScreen`, keyed by the symbol, so a different system drops the pick and the filters.
 *
 * `#/overview` decides its system once, when the ships read and the agent read have both settled, and holds it, so a
 * ship that arrives somewhere else does not flip the map under a drawn course. The decision is cleared while rendering
 * whenever the route's system changes, so `#/overview` → `#/system/B` → `#/overview` decides again. The agent is read
 * only on `#/overview`. The tab starts on Activity and goes back to it when the shown system changes from one symbol to
 * another; the fold is a module value (`panelHidden.ts`), so it outlives the section but not the page.
 */
export function OverviewSection({ system }: { system: string | null }) {
  const shipsQuery = useShipsQuery();
  const fleet = shipsQuery.data;
  const agent = useAgentQuery({ enabled: system === null });

  // The system `#/overview` shows: undefined until decided.
  const [held, setHeld] = useState<string | null | undefined>(undefined);
  let decided: string | null | undefined = system ?? held;
  if (system !== null && held !== undefined) setHeld(undefined);
  if (system === null && held === undefined && settled(shipsQuery) && settled(agent)) {
    decided = mapSystem(fleet, systemSymbolFromWaypoint(agent.data?.headquarters));
    setHeld(decided);
  }
  const shown = decided ?? null;

  const [tab, setTab] = useState<Tab>("activity");
  const [lastShown, setLastShown] = useState<string | null>(null);
  if (shown !== null && shown !== lastShown) {
    setLastShown(shown);
    if (lastShown !== null) setTab("activity");
  }
  const [panelHidden, setPanelHidden] = useState(readPanelHidden);
  const togglePanel = () => {
    writePanelHidden(!panelHidden);
    setPanelHidden(!panelHidden);
  };

  const waypointsQuery = useSystemWaypointsQuery(shown);
  const waypoints = waypointsQuery.data?.data;
  const rows = useMemo(() => (waypoints ? helmRows(waypoints, "", false) : []), [waypoints]);
  const tasks = useShipTaskReads(fleet);
  const ships = useMemo(() => (shown === null ? undefined : fleet?.filter((s) => s.nav.systemSymbol === shown)), [fleet, shown]);
  // The ships as a panel reads them: only this system's, and a list already on screen stays when a later poll fails.
  const shipsView: QueryStateSource<readonly Ship[]> = dataOnly({
    isLoading: shipsQuery.isLoading,
    isError: shipsQuery.isError,
    error: shipsQuery.error,
    data: ships,
  });

  const counts: SystemCounts | null =
    shown !== null && waypoints !== undefined && waypoints.length > 0
      ? {
          waypoints: waypoints.length,
          markets: rows.filter((r) => r.market).length,
          shipyards: rows.filter((r) => r.shipyard).length,
          ships: ships?.length,
        }
      : null;

  let body: ReactNode;
  if (shown !== null && waypoints !== undefined && waypoints.length > 0) {
    body = (
      <MapScreen
        key={shown}
        symbol={shown}
        waypoints={waypoints}
        rows={rows}
        ships={ships}
        shipsView={shipsView}
        shipsError={shipsQuery.isError && fleet === undefined ? shipsQuery.error.message : null}
        tasks={tasks}
        tab={tab}
        onTab={setTab}
        panelHidden={panelHidden}
      />
    );
  } else {
    // No map to draw: the map cell says why, and the panel keeps its Activity and Problems tabs (nothing on them is a pick).
    let note: ReactNode;
    let map: ReactNode;
    if (decided === undefined) {
      note = "Loading…";
      map = <p className="lcars-query-state">Loading…</p>;
    } else if (shown === null) {
      note = "No system to show";
      map = (
        <QueryState query={agent} empty="Sign in to see your home system.">
          {() => <p className="lcars-query-state lcars-query-state--muted">No home system known.</p>}
        </QueryState>
      );
    } else if (waypoints?.length === 0) {
      note = `No waypoints known for ${shown}`;
      map = <p className="lcars-query-state lcars-query-state--muted">{note}</p>;
    } else {
      const state = dataOnly(waypointsQuery);
      note = state.isLoading ? "Loading…" : state.isError ? (state.error?.message ?? "Request failed") : "No waypoints";
      map = <QueryState query={state} empty="No waypoints" notConfigured="No waypoints">{() => null}</QueryState>;
    }
    body = (
      <MapBody
        panelHidden={panelHidden}
        map={map}
        aside={
          <SidePanel
            tab={tab}
            onTab={setTab}
            systemSymbol={shown}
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
      <MapStrip symbol={shown} counts={counts} panelHidden={panelHidden} onTogglePanel={togglePanel} />
      {body}
    </div>
  );
}
