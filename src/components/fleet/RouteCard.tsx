import { Fragment } from "react";
import type { RoutesEarnings } from "../../api/agentService";
import { shipHref, systemHref } from "../../routing/route";
import { GoodName } from "../common/GoodName";
import { CreditsPerHourChart } from "../autopilot/CreditsPerHourChart";
import { KindDot } from "./KindDot";
import { countedHours, creditsPerHour, durationWords, netClass, roundCredits, rowWords, systemOf, type RouteRow, type ShipOnRoute } from "./routesView";

const LOSS_WORDS: Record<string, string> = {
  scout: "Scouting earns nothing by itself: it costs fuel and keeps the prices fresh.",
  construction: "Construction earns nothing: what goes out is the price of the material and the fuel.",
};
const lossWords = (row: RouteRow) => LOSS_WORDS[row.kind ?? ""] ?? "This route lost money in the window: more went out than came in.";

/** A route's goods as its card words them, each with its sprite; a row that names no good keeps its words. */
function RouteGoods({ words: { goods, symbols } }: { words: ReturnType<typeof rowWords> }) {
  if (!symbols?.length) return goods;
  return goods.split(", ").map((word, i) => (
    <Fragment key={i}>
      {i > 0 && ", "}
      <GoodName symbol={symbols[i] ?? ""} size={24}>{word}</GoodName>
    </Fragment>
  ));
}

/** The card of the picked row. `ships` is `undefined` while the task read has not answered. */
export function RouteCard({ read, row, ships, windowWords }: {
  read: RoutesEarnings;
  row: RouteRow;
  ships: readonly ShipOnRoute[] | undefined;
  windowWords: string;
}) {
  const words = rowWords(row);
  const route = row.row === "route";
  const hours = countedHours(read);
  const perHour = (value: number | undefined) => (value === undefined || hours === null ? null : roundCredits(value / hours));
  const net = row.money?.netPerHour ?? null;
  const perShip = net === null || !ships?.length ? null : roundCredits(net / ships.length);
  const place = row.from ?? row.to;
  const lines: [label: string, value: string, className?: string][] = [
    ["Came in", creditsPerHour(perHour(row.money?.income))],
    ["Went out (goods, fuel)", creditsPerHour(perHour(row.money?.costs))],
    ...(route
      ? ([
          ["Per ship", creditsPerHour(perShip), netClass(perShip)],
          ["Cycles finished", row.cycles === null ? "—" : String(row.cycles)],
          ["A cycle takes", durationWords(row.averageSeconds)],
        ] satisfies typeof lines)
      : []),
  ];
  return (
    <section className="lcars-fleet__card lcars-routes__card" aria-label="Route">
      <div className="lcars-fleet__card-head">
        <h3 className="lcars-routes__card-title">
          <KindDot kind={words.dot} />
          {route ? words.path : words.work}
        </h3>
        <b className={netClass(net)}>{creditsPerHour(net)}</b>
      </div>
      <p>
        {words.what ?? (
          <>
            {words.work} · <RouteGoods words={words} />
          </>
        )}
      </p>
      <div className="lcars-routes__chart">
        <p className="lcars-routes__chart-head">
          <span>Net per hour · credits</span>
          <span>{windowWords}</span>
        </p>
        <CreditsPerHourChart hours={read.steps.map((s, i) => ({ end: s.end, perHour: row.money?.stepNetPerHour[i] ?? null }))} />
      </div>
      <dl className="lcars-routes__lines">
        {lines.map(([label, value, className]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={className}>{value}</dd>
          </div>
        ))}
      </dl>
      {route && (
        <div className="lcars-routes__ships">
          <p>Ships on it</p>
          {ships === undefined ? (
            <p>Not known: the task read has not answered.</p>
          ) : ships.length === 0 ? (
            <p>No ship is on it now.</p>
          ) : (
            <ul>
              {ships.map((s) => (
                <li key={s.symbol}>
                  <a href={shipHref(s.symbol)}>{`${s.symbol}${s.noMarket ? " · market not chosen yet" : ""} ›`}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {route && net !== null && net < 0 && <p className="lcars-routes__why">{lossWords(row)}</p>}
      {route && place !== null && (
        <a className="lcars-routes__map" href={systemHref(systemOf(place))}>Show on map ›</a>
      )}
    </section>
  );
}
