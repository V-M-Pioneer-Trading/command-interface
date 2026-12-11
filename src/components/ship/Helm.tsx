import { useMemo, useState } from "react";
import { useSystemWaypointsQuery } from "../../hooks/queries";
import type { ShipActions } from "../../hooks/useShipActions";
import { FLIGHT_MODES } from "../../api/fleetService";
import type { Ship } from "../../api/agentService";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { PillButton } from "../common/PillButton";
import { QueryState } from "../common/QueryState";
import { statusWhere } from "../common/statusWords";
import { helmRows, typeCounts, type HelmWaypoint } from "./helmRows";

const ALL = "ALL";
const NO_WAYPOINTS: HelmWaypoint[] = [];

const titleCase = (word: string) => word.charAt(0) + word.slice(1).toLowerCase();

/** Helm: where this ship can go, with real distances, and how it flies there. */
export function Helm({ ship, actions }: { ship: Ship; actions: ShipActions }) {
  const query = useSystemWaypointsQuery(ship.nav.systemSymbol);
  const { act, blocked } = actions;
  const [filter, setFilter] = useState<string>(ALL);
  const [destination, setDestination] = useState<string | null>(null);

  const waypoints = query.data?.data ?? NO_WAYPOINTS;
  // In transit `nav.waypointSymbol` is the destination: distances are measured from it, but the ship is not there (no HERE).
  const from = ship.nav.waypointSymbol;
  const rows = useMemo(() => helmRows(waypoints, from, ship.nav.status !== "IN_TRANSIT"), [waypoints, from, ship.nav.status]);
  const types = useMemo(() => typeCounts(rows), [rows]);
  // A filter whose type left the list shows All, without rewriting the choice.
  const shownFilter = types.some((t) => t.type === filter) ? filter : ALL;
  const shown = shownFilter === ALL ? rows : rows.filter((r) => r.type === shownFilter);
  const chosen = rows.find((r) => r.symbol === destination && !r.here) ?? null;

  const status = ship.nav.status;
  const mode = FLIGHT_MODES.find((m) => m === ship.nav.flightMode) ?? "CRUISE";
  const prefix = `${ship.nav.systemSymbol}-`;

  return (
    <Panel title="Helm · set course" accent="blue" className="lcars-ship__helm">
      <QueryState query={query} empty="No waypoints">
        {() => (
          <>
            <JoinedButtons
              label="Waypoint type"
              accent="blue"
              loose
              reclickable
              options={[ALL, ...types.map((t) => t.type)]}
              value={shownFilter}
              onChange={setFilter}
              labelOf={(t) => (t === ALL ? `All ${String(rows.length)}` : `${t.replaceAll("_", " ")} ${String(types.find((x) => x.type === t)?.count ?? 0)}`)}
            />
            <p className="lcars-ship__hint">
              Distances from {from}
              {status === "IN_TRANSIT" ? " (where this ship is bound)" : ""}
            </p>
            <ul className="lcars-ship__helm-list">
              {shown.map((row) => (
                <li key={row.symbol}>
                  <button
                    type="button"
                    className={`lcars-ship__dest${row.symbol === chosen?.symbol ? " is-chosen" : ""}`}
                    aria-pressed={row.symbol === chosen?.symbol}
                    disabled={row.here}
                    title={row.here ? "The ship is here" : undefined}
                    onClick={() => { setDestination(row.symbol); }}
                  >
                    <span className="lcars-ship__dest-name">
                      {row.symbol.startsWith(prefix) ? row.symbol.slice(prefix.length) : row.symbol}
                    </span>
                    <span className="lcars-ship__dest-type">{row.type.replaceAll("_", " ")}</span>
                    {row.market && <span className="lcars-ship__mark">Market</span>}
                    {row.shipyard && <span className="lcars-ship__mark">Shipyard</span>}
                    <span className="lcars-ship__dest-dist">
                      {row.here ? "HERE" : row.distance === null ? "—" : `${String(row.distance)} units`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryState>
      {status !== "IN_TRANSIT" && (
        <div className="lcars-ship__flight">
          <div className="lcars-ship__flight-head">
            <span>Flight mode</span>
            <strong>{titleCase(mode)}</strong>
          </div>
          <JoinedButtons
            label="Flight mode"
            accent="blue"
            options={FLIGHT_MODES}
            value={mode}
            disabled={blocked !== null}
            title={blocked ?? undefined}
            labelOf={titleCase}
            onChange={(flightMode) => { act({ kind: "flightMode", flightMode }); }}
          />
        </div>
      )}
      {chosen && <p className="lcars-ship__hint">Destination: {chosen.symbol}</p>}
      {status !== "IN_TRANSIT" && (
        <PillButton
          accent="blue"
          disabled={blocked !== null || chosen === null}
          title={blocked ?? (chosen === null ? "Choose a destination" : undefined)}
          onClick={() => { if (chosen) act({ kind: "navigate", waypointSymbol: chosen.symbol, orbitFirst: status === "DOCKED" }); }}
        >
          {actions.pending === "navigate" ? "Navigating..." : "Navigate"}
        </PillButton>
      )}
      {status === "DOCKED" && <p className="lcars-ship__hint">Navigating leaves the dock first.</p>}
      {status === "IN_TRANSIT" && <p className="lcars-ship__hint">{statusWhere("IN_TRANSIT")} {ship.nav.waypointSymbol}.</p>}
    </Panel>
  );
}
