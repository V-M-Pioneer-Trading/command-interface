import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { useStoredMarketsQuery } from "../../hooks/queries";
import { Panel } from "../common/Panel";
import { statusWord, UNDER_WAY } from "../common/statusWords";
import { PillButton } from "../common/PillButton";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import { placeTags } from "../map/placeTags";
import { marketKnown, marketWords, toolRows, type PlaceTool } from "../overview/placeTool";
import { shipHref } from "../../routing/route";
import { stillNeeded, type SiteRead } from "../../utils/construction";
import { ConstructionBlock } from "./ConstructionBlock";
import { distanceUnits } from "./distance";
import { shortSymbol } from "../../utils/spaceTraders";
import { typeWords } from "./typeCopy";
import "./SystemPanels.css";
import "../overview/PlaceTools.css";

/**
 * A waypoint picked, no ship: what it is (symbol, type, tags of what it has and lacks, one line of what we know), who is
 * here (each ship opens its screen, a "Fit ›" link at a place with a shipyard), what is in orbit around it, the three
 * rows Map, Market and Shipyard (a row chooses what the middle of Overview shows, and says its tool's state; a place
 * without the tool keeps the row, dim, with its reason), and every ship of the system that could be sent here with its
 * real distance. The market line comes from the cache only (a disabled read): the panel sends nothing.
 */
export function WaypointPanel({
  systemSymbol: system,
  waypoint,
  waypoints,
  site,
  onOpenConstruction,
  ships,
  tool,
  onTool,
  onPickWaypoint,
  onSend,
  onDeselect,
}: {
  systemSymbol: string;
  waypoint: Waypoint;
  waypoints: readonly Waypoint[];
  /** The construction site here, when the waypoint is under construction (meta#521). */
  site?: SiteRead | undefined;
  onOpenConstruction?: (() => void) | undefined;
  /** This system's ships: loading, the error or the list. */
  ships: QueryStateSource<readonly Ship[]>;
  /** What the middle shows for this pick. */
  tool: PlaceTool;
  onTool: (tool: PlaceTool) => void;
  onPickWaypoint: (symbol: string) => void;
  /** "Send a ship here": pick that ship with this waypoint as its destination. */
  onSend: (shipSymbol: string) => void;
  onDeselect: () => void;
}) {
  // What orbits it is read from the list (`orbits` of the others), the same fact the layout fans onto a ring.
  const traits = waypoint.traits.map((t) => t.symbol);
  const hasYard = traits.includes("SHIPYARD");
  const orbitals = waypoints.filter((w) => w.orbits === waypoint.symbol);
  const tags = placeTags(waypoint);
  // A disabled read: it never sends, it only shows what the Market tool (or Cargo's line) already stored.
  const [stored] = useStoredMarketsQuery([waypoint.symbol], { enabled: false });
  const known = marketKnown({ data: stored?.data, error: stored?.error });
  const rows = toolRows(traits, known);

  return (
    <Panel title={shortSymbol(waypoint.symbol, system)} accent="blue" className="lcars-system__detail">
      <p className="lcars-system__head-text">
        <span className="lcars-system__big">{typeWords(waypoint.type)}</span>
      </p>
      {(tags.has.length > 0 || tags.lacks.length > 0) && (
        <ul className="lcars-place-card__tags" aria-label="Tags">
          {tags.has.map((t) => <li key={t} className="lcars-place-card__tag">{t}</li>)}
          {tags.lacks.map((t) => <li key={t} className="lcars-place-card__tag is-lack">{t}</li>)}
        </ul>
      )}
      <p className="lcars-system__line">{traits.includes("MARKETPLACE") && !traits.includes("UNCHARTED") ? marketWords(known) : tags.know}</p>

      {site !== undefined && <ConstructionBlock key={waypoint.symbol} waypoint={waypoint.symbol} waypoints={waypoints} read={site} onOpenTab={onOpenConstruction} />}

      <h3 className="lcars-system__sub">Our ships here</h3>
      <QueryState query={ships}>
        {(list) => {
          const here = list.filter((s) => s.nav.status !== "IN_TRANSIT" && s.nav.waypointSymbol === waypoint.symbol);
          return here.length === 0 ? (
            <p className="lcars-system__none">Nobody</p>
          ) : (
            <ul className="lcars-system__plain">
              {here.map((s) => (
                <li key={s.symbol}>
                  <a className="lcars-system__link" href={shipHref(s.symbol)}>{s.symbol}</a>{" "}
                  <span className="lcars-system__line">{statusWord(s.nav.status)}</span>
                  {hasYard && (
                    <>
                      {" "}
                      <a className="lcars-system__fit" href={shipHref(s.symbol, "parts")}>Fit ›</a>
                    </>
                  )}
                  {site?.state === "stored" && (s.cargo.inventory ?? []).some((i) => i.units > 0 && stillNeeded(site, i.symbol) > 0) && (
                    <>
                      {" "}
                      <a className="lcars-system__fit" href={shipHref(s.symbol, "cargo")}>Supply ›</a>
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

      <ul className="lcars-place__tools" aria-label="Place tools">
        {rows.map((r) => (
          <li key={r.tool}>
            <button
              type="button"
              className={`lcars-place__tool${r.tool === tool ? " is-chosen" : ""}${r.dim === undefined ? "" : " is-dim"}`}
              aria-pressed={r.tool === tool}
              disabled={r.dim !== undefined}
              title={r.dim}
              onClick={() => { onTool(r.tool); }}
            >
              <span className="lcars-place__tool-name">{r.label}</span>
              <span className="lcars-place__tool-sub">{r.subtitle}</span>
            </button>
          </li>
        ))}
      </ul>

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
