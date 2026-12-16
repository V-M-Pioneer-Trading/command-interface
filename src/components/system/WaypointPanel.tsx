import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { waypointSpriteId } from "../../map/sprites/registry";
import { Panel } from "../common/Panel";
import { statusWord, UNDER_WAY } from "../common/statusWords";
import { PillButton } from "../common/PillButton";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import { shipHref } from "../../routing/route";
import { WaypointTabs } from "./WaypointTabs";
import { distanceUnits } from "./distance";
import { Sprite } from "./Sprite";
import { shortSymbol } from "../../utils/spaceTraders";
import { blurbOf, typeWords } from "./typeCopy";
import "./SystemPanels.css";

/**
 * A waypoint picked, no ship: what it is, who is here, what is in orbit around it, its market (read on
 * click) and, for a waypoint with a shipyard, the Shipyard tab where a ship is bought and a "Fit ›" link per ship here
 * (its Systems tab), and every ship of the system that could be sent here with its real distance.
 */
export function WaypointPanel({
  systemSymbol: system,
  waypoint,
  waypoints,
  ships,
  onPickWaypoint,
  onSend,
  onDeselect,
}: {
  systemSymbol: string;
  waypoint: Waypoint;
  waypoints: readonly Waypoint[];
  /** This system's ships: loading, the error or the list. */
  ships: QueryStateSource<readonly Ship[]>;
  onPickWaypoint: (symbol: string) => void;
  /** "Send a ship here": pick that ship with this waypoint as its destination. */
  onSend: (shipSymbol: string) => void;
  onDeselect: () => void;
}) {
  // What orbits it is read from the list (`orbits` of the others), the same fact the layout fans onto a ring.
  const hasYard = waypoint.traits.some((t) => t.symbol === "SHIPYARD");
  const orbitals = waypoints.filter((w) => w.orbits === waypoint.symbol);

  return (
    <Panel title={shortSymbol(waypoint.symbol, system)} accent="blue" className="lcars-system__detail">
      <div className="lcars-system__head">
        <Sprite id={waypointSpriteId(waypoint.symbol, waypoint.type)} />
        <div className="lcars-system__head-text">
          <span className="lcars-system__big">{typeWords(waypoint.type)}</span>
          <span className="lcars-system__line">
            At {waypoint.x}, {waypoint.y}
            {waypoint.orbits ? ` · orbits ${shortSymbol(waypoint.orbits, system)}` : ""}
          </span>
        </div>
      </div>
      <p className="lcars-system__blurb">{blurbOf(waypoint.type)}</p>

      {waypoint.traits.length > 0 && (
        <ul className="lcars-system__chips" aria-label="Traits">
          {waypoint.traits.map((t) => (
            <li key={t.symbol} className="lcars-system__chip">{t.name ?? t.symbol}</li>
          ))}
        </ul>
      )}

      <h3 className="lcars-system__sub">Ships here</h3>
      <QueryState query={ships}>
        {(list) => {
          const here = list.filter((s) => s.nav.status !== "IN_TRANSIT" && s.nav.waypointSymbol === waypoint.symbol);
          return here.length === 0 ? (
            <p className="lcars-system__none">Nobody</p>
          ) : (
            <ul className="lcars-system__plain">
              {here.map((s) => (
                <li key={s.symbol}>
                  {s.symbol} <span className="lcars-system__line">{statusWord(s.nav.status)}</span>
                  {hasYard && (
                    <>
                      {" "}
                      <a className="lcars-system__fit" href={shipHref(s.symbol, "systems")}>Fit ›</a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          );
        }}
      </QueryState>

      {orbitals.length > 0 && (
        <>
          <h3 className="lcars-system__sub">In orbit around it</h3>
          <ul className="lcars-system__chips">
            {orbitals.map((o) => (
              <li key={o.symbol}>
                <button type="button" className="lcars-system__chip lcars-system__chip--button" onClick={() => { onPickWaypoint(o.symbol); }}>
                  {shortSymbol(o.symbol, system)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <WaypointTabs key={waypoint.symbol} waypoint={waypoint} />

      <h3 className="lcars-system__sub">Send a ship here</h3>
      <QueryState query={ships}>
        {(list) =>
          list.length === 0 ? (
            <p className="lcars-system__none">No ships in {system}</p>
          ) : (
            <ul className="lcars-system__rows">
              {list.map((s) => {
                const distance = s.nav.status === "IN_TRANSIT" ? null : distanceUnits(waypoints, s.nav.waypointSymbol, waypoint.symbol);
                return (
                  <li key={s.symbol}>
                    <button
                      type="button"
                      className="lcars-system__row lcars-system__row--plain"
                      disabled={s.nav.status === "IN_TRANSIT"}
                      title={s.nav.status === "IN_TRANSIT" ? "The ship is under way" : undefined}
                      onClick={() => { onSend(s.symbol); }}
                    >
                      <span className="lcars-system__row-name">{s.symbol}</span>
                      {" "}
                      <span className="lcars-system__row-right">
                        {s.nav.status === "IN_TRANSIT" ? UNDER_WAY : s.nav.waypointSymbol === waypoint.symbol ? "Here" : `${distance === null ? "—" : String(distance)} units`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryState>

      <div className="lcars-system__spacer" />
      <div className="lcars-system__buttons">
        <PillButton accent="blue" onClick={onDeselect}>Deselect</PillButton>
      </div>
    </Panel>
  );
}
