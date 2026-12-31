import type { Ship } from "../../api/agentService";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import type { TaskRead } from "../../hooks/queries";
import { kindOf, phaseOf, workKindLabel } from "../fleet/fleetView";
import { statusWord } from "../common/statusWords";
import type { HelmRow } from "../ship/helmRows";
import { shortSymbol } from "../../utils/spaceTraders";
import { listedWaypoints, typeWords } from "./typeCopy";
import "./SystemPanels.css";

/** The system's ships as rows. A click on a row picks, as a click on the map does. */
export function ShipsList({
  systemSymbol,
  ships,
  tasks,
  onPickShip,
}: {
  systemSymbol: string;
  /** This system's ships: loading, the error or the list. */
  ships: QueryStateSource<readonly Ship[]>;
  tasks: ReadonlyMap<string, TaskRead>;
  onPickShip: (symbol: string) => void;
}) {
  return (
    <>
      <QueryState query={ships}>
        {(list) =>
          list.length === 0 ? (
            <p className="lcars-system__none">No ships in {systemSymbol}</p>
          ) : (
            <ul className="lcars-system__rows">
              {list.map((ship) => {
                const read = tasks.get(ship.symbol);
                const kind = kindOf(read);
                const phase = phaseOf(read);
                const where =
                  ship.nav.status === "IN_TRANSIT"
                    ? `→ ${shortSymbol(ship.nav.route.destination.symbol, systemSymbol)}`
                    : shortSymbol(ship.nav.waypointSymbol, systemSymbol);
                return (
                  <li key={ship.symbol}>
                    <button type="button" className={`lcars-system__row lcars-system__row--${kind}`} onClick={() => { onPickShip(ship.symbol); }}>
                      <span className="lcars-system__row-name">{ship.symbol}</span>
                      {" "}
                      <span className="lcars-system__row-right">
                        {statusWord(ship.nav.status)} · {where}
                      </span>
                      {" "}
                      <span className="lcars-system__row-sub">
                        {workKindLabel(kind)}
                        {phase ? ` · ${phase}` : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryState>
      <p className="lcars-system__hint-text">Pick a ship or a place, here or on the map. Asteroids are picked on the map.</p>
    </>
  );
}

/** The system's waypoints as rows, in symbol order, without the ones picked on the map only. */
export function WaypointsList({
  systemSymbol,
  rows,
  marks,
  onPickWaypoint,
}: {
  systemSymbol: string;
  rows: readonly HelmRow[];
  /** The mark of each waypoint under construction (meta#521). */
  marks: ReadonlyMap<string, string>;
  onPickWaypoint: (symbol: string) => void;
}) {
  return (
    <>
      <ul className="lcars-system__rows">
        {listedWaypoints(rows).map((row) => (
          <li key={row.symbol}>
            <button type="button" className="lcars-system__row lcars-system__row--plain" onClick={() => { onPickWaypoint(row.symbol); }}>
              <span className="lcars-system__row-name">{shortSymbol(row.symbol, systemSymbol)}</span>
              {" "}
              <span className="lcars-system__row-right">{typeWords(row.type)}</span>
              {" "}
              {(row.market || row.shipyard) && (
                <span className="lcars-system__row-sub">
                  {[row.market ? "Market" : null, row.shipyard ? "Shipyard" : null].filter((m) => m !== null).join(" · ")}
                </span>
              )}
              {marks.has(row.symbol) && <span className="lcars-system__row-sub lcars-system__construction">{marks.get(row.symbol)}</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="lcars-system__hint-text">Pick a ship or a place, here or on the map. Asteroids are picked on the map.</p>
    </>
  );
}
