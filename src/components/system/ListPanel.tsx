import type { Ship } from "../../api/agentService";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import type { TaskRead } from "../../hooks/queries";
import { kindOf, phaseOf, workKindLabel } from "../fleet/fleetView";
import { statusWord } from "../common/statusWords";
import type { HelmRow } from "../ship/helmRows";
import { shortSymbol } from "../../utils/spaceTraders";
import { MAP_ONLY_TYPES, typeWords } from "./typeCopy";

export type Tab = "ships" | "waypoints";
const TABS: readonly Tab[] = ["ships", "waypoints"];

/** Nothing picked: the system's ships and its waypoints, two tabs. A click on a row picks, as a click on the map does. */
export function ListPanel({
  systemSymbol,
  tab,
  onTab,
  ships,
  tasks,
  rows,
  onPickShip,
  onPickWaypoint,
}: {
  systemSymbol: string;
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** This system's ships: loading, the error, "never asked" (signed out) or the list. */
  ships: QueryStateSource<readonly Ship[]>;
  tasks: ReadonlyMap<string, TaskRead>;
  rows: readonly HelmRow[];
  onPickShip: (symbol: string) => void;
  onPickWaypoint: (symbol: string) => void;
}) {
  const listed = rows.filter((row) => !MAP_ONLY_TYPES.has(row.type));
  const shipCount = ships.data?.length;

  return (
    <Panel title={systemSymbol} accent="orange" className="lcars-system__list">
      <JoinedButtons
        label="Ships or waypoints"
        accent="tan"
        options={TABS}
        value={tab}
        onChange={onTab}
        labelOf={(t) => (t === "ships" ? `Ships${shipCount === undefined ? "" : ` ${String(shipCount)}`}` : `Waypoints ${String(listed.length)}`)}
      />
      {tab === "ships" ? (
        <QueryState query={ships} empty="Sign in to see ships.">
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
      ) : (
        <ul className="lcars-system__rows">
          {listed.map((row) => (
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
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="lcars-system__hint-text">Pick a ship or a place, here or on the map. Asteroids are picked on the map.</p>
    </Panel>
  );
}
