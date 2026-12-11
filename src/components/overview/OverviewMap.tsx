import { useCallback, useMemo } from "react";
import type { Ship } from "../../api/agentService";
import { useAgentQuery, useShipsQuery, useShipTaskReads, useSystemWaypointsQuery } from "../../hooks/queries";
import { navigateRoute, systemHref } from "../../routing/route";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { SystemCanvas, type CanvasPick } from "../map/SystemCanvas";
import { kindOf } from "../fleet/fleetView";
import { dataOnly } from "../ship/dataOnly";
import "./OverviewMap.css";

const NO_SHIPS: Ship[] = [];
const NO_MARKS = { ship: null, waypoint: null, destination: null };

/** The home system's map. A pick of a ship or a waypoint opens the System map section of that system; empty map does nothing. */
function HomeMap({ system }: { system: string }) {
  const waypoints = useSystemWaypointsQuery(system);
  const shipsQuery = useShipsQuery();
  const fleet = shipsQuery.data;
  const ships = useMemo(() => fleet?.filter((s) => s.nav.systemSymbol === system) ?? NO_SHIPS, [fleet, system]);
  // The same read as the Activity tab (one cache entry): a crowded place shows its ships by kind of work.
  const tasks = useShipTaskReads(fleet);
  const kindOfShip = useCallback((symbol: string) => kindOf(tasks.get(symbol)), [tasks]);

  // The pick lives in the System section, not in the hash: arriving there picks nothing.
  const onPick = (pick: CanvasPick | null) => {
    if (pick !== null) navigateRoute({ kind: "system", symbol: system });
  };

  return (
    <QueryState query={dataOnly(waypoints)} empty="No waypoints" notConfigured="No waypoints">
      {(response) =>
        response.data.length === 0 ? (
          <p className="lcars-query-state lcars-query-state--muted">No waypoints known for {system}</p>
        ) : (
          <SystemCanvas
            waypoints={response.data}
            ships={ships}
            marks={NO_MARKS}
            onPick={onPick}
            kindOf={kindOfShip}
            overlay={
              <>
                <a className="lcars-overview-map__full" href={systemHref(system)}>
                  Full map ›
                </a>
                {shipsQuery.isError && fleet === undefined && (
                  <span className="lcars-overview-map__note">Ships not shown: {shipsQuery.error.message}</span>
                )}
              </>
            }
          />
        )
      }
    </QueryState>
  );
}

/**
 * Overview's map: the operator's home system (the one `headquarters` is in) as wide as the section allows, with its
 * ships. It says why when there is no system to draw: signed out, still loading, a failed read, no headquarters.
 */
export function OverviewMap() {
  const agent = useAgentQuery();
  const system = systemSymbolFromWaypoint(agent.data?.headquarters);

  return (
    <Panel title={system ? `System map — ${system}` : "System map"} accent="blue" className="lcars-overview-map">
      <QueryState query={agent} empty="Sign in to see your home system.">
        {() =>
          system === null ? (
            <p className="lcars-query-state lcars-query-state--muted">No home system known.</p>
          ) : (
            <HomeMap system={system} />
          )
        }
      </QueryState>
    </Panel>
  );
}
