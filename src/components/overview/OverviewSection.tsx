import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Ship } from "../../api/agentService";
import { useOperator } from "../../context/OperatorContext";
import {
  useAgentQuery,
  useKnownSystemsQuery,
  useShipsQuery,
  useShipSystemWaypointReads,
  useShipTaskReads,
  useSystemWaypointsQuery,
} from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { navigateRoute, replaceRoute, useHash, type Route } from "../../routing/route";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { type QueryStateSource } from "../common/QueryState";
import { dataOnly } from "../ship/dataOnly";
import { helmRows } from "../ship/helmRows";
import { GalaxyScreen } from "./GalaxyScreen";
import { MapBody } from "./MapBody";
import { MapScreen } from "./MapScreen";
import { MapStrip, type GalaxyCounts, type SystemCounts } from "./MapStrip";
import { mapSystem } from "./mapSystem";
import { readPanelHidden, writePanelHidden } from "./panelHidden";
import { NOTHING_PICKABLE, galaxyPickable } from "./pickTargets";
import { SidePanel, type Tab } from "./SidePanel";
import { claimRegistration, isStartDecided, markStartDecided } from "./startDecision";
import "./OverviewSection.css";

/** A read that is no longer waiting for an answer: answered, failed, or never asked (signed out). */
const settled = (query: { status: string; fetchStatus: string }): boolean => query.status !== "pending" || query.fetchStatus === "idle";

const OVERVIEW: Route = { kind: "section", section: "overview" };
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The one map, at two levels. A system's map (`#/system/<symbol>`, `system` is the symbol) or the galaxy (`#/overview`
 * with `system` null) over the same strip and right panel; `SectionCell` renders this same element for both.
 *
 * The hash is the truth, after the first decision of the page load (`startDecision.ts`). Before it, `#/overview` runs
 * the start rule (`mapSystem`: the known system with the most ships, ties by symbol, none: the first known one, none
 * known: the galaxy level) and REPLACES the hash with `#/system/<symbol>` (an effect, never while rendering), showing the
 * decided system meanwhile so the galaxy never flashes; a `#/system/<symbol>` that is known opens and counts as the
 * decision, one that is not known (unlisted, or not charted with no answered read) runs the start rule and rewrites the
 * hash. A hash that is not exactly `#/overview` but reaches Overview (an unknown one, which `route.ts` never rewrites)
 * shows the start system and leaves the hash. After the decision `#/overview` is the galaxy (also the menu item from
 * another section and the browser's Back), a system's symbol is that system.
 *
 * KNOWN = charted on the systems list, or its own waypoint read answered (a ship in it triggers that read, once per page
 * load: it is what registers a newly reached system; the list is then asked again once for it). The decision waits for
 * Clerk (`isLoaded`: a signed-out look before it would write the wrong system into the URL), the ships, the systems list
 * and the reads of the ships' systems the list does not hold as charted; not for the agent, which is read only for the
 * home ring. With the list failing (no data at all) every ship system counts as known and `#/system/<symbol>` opens as
 * it always did. Nothing here is read for a system with no ship of ours, and no click, row, zoom or pan reads anything.
 *
 * It owns the strip, the right panel's frame, the tab and the fold, and the no-data answers. A system with waypoints
 * goes to `MapScreen`, keyed by the symbol, so a different system drops the pick and the filters; the galaxy is
 * `GalaxyScreen`. The tab starts on Activity and goes back to it whenever the level or the shown system changes; the
 * fold is a module value (`panelHidden.ts`), so it outlives the section but not the page.
 */
export function OverviewSection({ system }: { system: string | null }) {
  const { isLoaded } = useOperator();
  const queryClient = useQueryClient();
  const hash = useHash();
  const onOverviewHash = hash === "#/overview";

  const shipsQuery = useShipsQuery();
  const fleet = shipsQuery.data;
  const agent = useAgentQuery();
  const home = systemSymbolFromWaypoint(agent.data?.headquarters);
  const systemsQuery = useKnownSystemsQuery();
  const list = systemsQuery.data?.data;
  const listFailed = systemsQuery.isError && list === undefined;

  // The systems the operator's ships are in, one read each (once per page load), and what they answered.
  const shipSystems = useMemo(() => [...new Set((fleet ?? []).map((s) => s.nav.systemSymbol))].sort(byCode), [fleet]);
  const reads = useShipSystemWaypointReads(shipSystems);
  const charted = useMemo(() => new Set((list ?? []).filter((s) => s.charted).map((s) => s.symbol)), [list]);
  const answeredKey = shipSystems.filter((_, i) => reads[i]?.status === "success").join("|");
  const answered = useMemo(() => new Set(answeredKey === "" ? [] : answeredKey.split("|")), [answeredKey]);
  const known = useMemo(() => new Set([...charted, ...answered, ...(listFailed ? shipSystems : [])]), [charted, answered, listFailed, shipSystems]);

  // A system a ship's own read charted that the list did not hold: the list is asked once more for it, never in a loop.
  useEffect(() => {
    if (list === undefined) return;
    for (const symbol of answered) {
      if (!charted.has(symbol) && claimRegistration(symbol)) void queryClient.invalidateQueries({ queryKey: queryKeys.knownSystems() });
    }
  }, [list, charted, answered, queryClient]);

  const shipsSettled = isLoaded && settled(shipsQuery);
  const readsSettled = shipSystems.every((symbol, i) => charted.has(symbol) || reads[i]?.status !== "pending");
  const ready = shipsSettled && systemsQuery.status !== "pending" && readsSettled;
  const startSystem = ready ? mapSystem(fleet, known, listFailed ? home : null) : undefined;

  /** Whether a route's system may be opened: known, still waiting for an answer, or not (no map, no read). */
  const knownOf = (symbol: string): "yes" | "wait" | "no" => {
    if (listFailed) return "yes";
    if (systemsQuery.status === "pending") return "wait";
    if (charted.has(symbol)) return "yes";
    if (!shipsSettled) return "wait";
    const at = shipSystems.indexOf(symbol);
    if (at === -1) return "no";
    const status = reads[at]?.status;
    return status === "pending" ? "wait" : status === "success" ? "yes" : "no";
  };
  const verdict = system === null ? null : knownOf(system);

  // What is shown: undefined = still deciding (Loading…), null = the galaxy, a symbol = that system's map. `held` is the
  // start system decided on a bare `#/overview`, kept until the hash it was written to catches up.
  const [held, setHeld] = useState<string | null | undefined>(undefined);
  let shown: string | null | undefined;
  if (system !== null) {
    if (held !== undefined) setHeld(undefined);
    shown = verdict === "yes" ? system : verdict === "wait" ? undefined : startSystem;
  } else if (onOverviewHash) {
    if (held !== undefined) shown = held;
    else if (isStartDecided()) shown = null;
    else {
      shown = startSystem;
      if (startSystem !== undefined) setHeld(startSystem);
    }
  } else {
    shown = startSystem;
  }

  useEffect(() => {
    if (shown === undefined) return;
    if (system !== null) {
      if (verdict === "yes") markStartDecided();
      else if (verdict === "no") {
        markStartDecided();
        replaceRoute(shown === null ? OVERVIEW : { kind: "system", symbol: shown });
      }
    } else if (!isStartDecided()) {
      markStartDecided();
      if (onOverviewHash && shown !== null) replaceRoute({ kind: "system", symbol: shown });
    }
  }, [shown, system, verdict, onOverviewHash]);

  const openSystem = (symbol: string) => { navigateRoute({ kind: "system", symbol }); };
  const backToGalaxy = () => { navigateRoute(OVERVIEW); };

  const [tab, setTab] = useState<Tab>("activity");
  const [lastShown, setLastShown] = useState<string | null | undefined>(undefined);
  if (shown !== undefined && shown !== lastShown) {
    setLastShown(shown);
    if (lastShown !== undefined) setTab("activity");
  }
  const [panelHidden, setPanelHidden] = useState(readPanelHidden);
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
  const galaxyRows = useMemo(
    () =>
      galaxyPickable(
        (target) => (target.kind === "ship" ? (fleet?.find((s) => s.symbol === target.symbol)?.nav.systemSymbol ?? null) : systemSymbolFromWaypoint(target.symbol)),
        (symbol) => known.has(symbol),
      ),
    [fleet, known],
  );

  let body: ReactNode;
  if (shown === null) {
    body = (
      <GalaxyScreen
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
          const target = hit.kind === "ship" ? fleet?.find((s) => s.symbol === hit.symbol)?.nav.systemSymbol : systemSymbolFromWaypoint(hit.symbol);
          if (target && known.has(target)) openSystem(target);
        }}
      />
    );
  } else if (shown !== undefined && waypoints !== undefined && waypoints.length > 0) {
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
        onBackToGalaxy={backToGalaxy}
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
      map = <p className={`lcars-query-state${state.isError ? " lcars-query-state--error" : ""}`}>{note}</p>;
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
        onTogglePanel={togglePanel}
      />
      {body}
    </div>
  );
}
