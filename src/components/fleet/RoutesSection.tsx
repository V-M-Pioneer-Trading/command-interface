import { Fragment, useState } from "react";
import { GoodName } from "../common/GoodName";
import type { RoutesEarnings, RoutesWindow } from "../../api/agentService";
import type { ShipTask } from "../../api/automationService";
import { ApiError } from "../../api/client";
import { useAllShipTasks, useRouteEarningsQuery } from "../../hooks/queries";
import { countingSince } from "../../utils/earnings";
import { formatNumber } from "../../utils/formatNumber";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { FleetViews } from "./FleetViews";
import { KindDot } from "./KindDot";
import { RouteCard } from "./RouteCard";
import { creditsPerHour, netClass, roundCredits, rowKey, rowWords, shipsByRow, sortedRows } from "./routesView";
import "./FleetSection.css";
import "./RoutesSection.css";

const WINDOWS: Record<RoutesWindow, { block: string; words: string }> = {
  "1h": { block: "Last hour", words: "the last hour" },
  "6h": { block: "6 h", words: "the last 6 h" },
  reset: { block: "Since reset", words: "since the reset" },
};

/**
 * `#/fleet/routes` (meta#494): what the fleet flies and what it earns, from the one public routes read of the shown
 * window (meta#492) and the shared task read for the ships of a row. Mounted only while shown, so nothing polls behind
 * another view. A 503 ("ask later") keeps the last answer; any other failure does not show old money.
 */
export function RoutesSection() {
  const [window, setWindow] = useState<RoutesWindow>("6h");
  const query = useRouteEarningsQuery(window);
  const tasks = useAllShipTasks();
  // Held here: a window not read yet unmounts the list, and the pick must outlast that.
  const [picked, setPicked] = useState<string | null>(null);
  const busy = query.error instanceof ApiError && query.error.status === 503;
  const read = query.status === "success" || busy ? query.data : undefined;

  // No total and no row: nothing was read, so no count either.
  const routes = read && (read.total !== null || read.rows.length > 0) ? read.rows.filter((r) => r.row === "route").length : undefined;
  const net = read?.total?.netPerHour ?? null;

  return (
    <div className="lcars-fleet lcars-routes">
      <div className="lcars-fleet__head lcars-routes__head" data-testid="routes-strip">
        <h2 className="lcars-fleet__title">Fleet · routes</h2>
        <span className="lcars-routes__facts">
          {routes ?? "—"} {routes === 1 ? "route" : "routes"} · net{" "}
          <b className={netClass(net)}>{creditsPerHour(net)}</b>
        </span>
        {/* Since the reset the ledger may be younger than the reset, so it always says since when. */}
        {read && (window === "reset" || !read.covered) && (
          <span className="lcars-routes__since">{countingSince(read.countsSince)}</span>
        )}
        {busy && read && <span className="lcars-routes__since">Not refreshed: the earnings reads are busy</span>}
        <FleetViews current="routes" />
        <JoinedButtons
          label="Window"
          options={Object.keys(WINDOWS) as RoutesWindow[]}
          value={window}
          labelOf={(w) => WINDOWS[w].block}
          onChange={setWindow}
        />
      </div>
      {read ? <Routes read={read} tasks={tasks} windowWords={WINDOWS[window].words} picked={picked} onPick={setPicked} /> : <QueryState query={query}>{() => null}</QueryState>}
    </div>
  );
}

/** A route's goods as its row words them, each with its sprite; a row that names no good keeps its words. */
function RouteGoods({ words: { goods, symbols } }: { words: ReturnType<typeof rowWords> }) {
  if (!symbols?.length) return goods;
  return goods.split(", ").map((word, i) => (
    <Fragment key={i}>
      {i > 0 && ", "}
      <GoodName symbol={symbols[i] ?? ""} size={24}>{word}</GoodName>
    </Fragment>
  ));
}

function Routes({ read, tasks, windowWords, picked, onPick }: {
  read: RoutesEarnings;
  tasks: readonly ShipTask[] | undefined;
  windowWords: string;
  picked: string | null;
  onPick: (key: string) => void;
}) {
  const rows = sortedRows(read.rows);
  const ships = shipsByRow(rows, tasks ?? []);
  const shown = rows.find((r) => rowKey(r) === picked) ?? rows[0];
  const shipsOf = (key: string) => (tasks === undefined ? undefined : (ships.get(key) ?? []));

  return (
    <div className="lcars-fleet__columns lcars-routes__columns">
      <Panel title="What the fleet flies · best first" accent="tan" className="lcars-routes__panel">
        {rows.length === 0 ? (
          <p className="lcars-fleet__empty">
            {read.countsSince === null ? "Nothing counted yet" : read.covered ? "No money moved in this window" : "Nothing read for this window"}
          </p>
        ) : (
          <>
            {rows.every((r) => r.row !== "route") && (
              <p className="lcars-fleet__empty">No route in this window. The money below belongs to none.</p>
            )}
            <div className="lcars-routes__row lcars-routes__columns-head" aria-hidden="true">
              <span>Work</span>
              <span>From → to</span>
              <span>Ships</span>
              <span>Net cr/h</span>
              <span>Per ship</span>
            </div>
            <ul className="lcars-routes__list" aria-label="Routes">
              {rows.map((row) => {
                const key = rowKey(row);
                const words = rowWords(row);
                const count = row.row === "route" ? shipsOf(key)?.length : undefined;
                const rowNet = row.money?.netPerHour ?? null;
                const perShip = rowNet === null || !count ? null : roundCredits(rowNet / count);
                return (
                  <li key={key}>
                    <button type="button" className="lcars-routes__row" aria-pressed={row === shown} onClick={() => { onPick(key); }}>
                      <span className="lcars-routes__work">
                        <KindDot kind={words.dot} />
                        {words.work}
                      </span>
                      <span className="lcars-routes__path">
                        <b>{words.path}</b>
                        <span>
                          <RouteGoods words={words} />
                        </span>
                      </span>
                      <span className="lcars-routes__ships-count" data-label="ships">{count ?? "—"}</span>
                      <b className={netClass(rowNet)} data-label="cr/h">{rowNet === null ? "—" : formatNumber(rowNet)}</b>
                      <span className="lcars-routes__per" data-label="per ship">{perShip === null ? "—" : formatNumber(perShip)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <p className="lcars-routes__foot">
          Net is what came in minus goods and fuel. Ships and parts bought are not in it. The rows add up to the fleet&apos;s number, apart from rounding per hour.
        </p>
      </Panel>
      {shown && (
        <div className="lcars-routes__side">
          <RouteCard key={`${rowKey(shown)}${windowWords}`} read={read} row={shown} ships={shipsOf(rowKey(shown))} windowWords={windowWords} />
        </div>
      )}
    </div>
  );
}
