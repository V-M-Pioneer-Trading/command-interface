import { useSystemMarketsQuery } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import { formatNumber } from "../../utils/formatNumber";
import type { HelmWaypoint } from "../ship/helmRows";
import { distanceUnits } from "../system/distance";
import { elsewhereOf, whereToGo, type Side, type Where } from "./elsewhere";
import { ageWords, isOld, type MarketRow } from "./tradingView";
import "./ElsewhereAt.css";

const cr = (n: number) => `${formatNumber(n)}cr`;
const readWords = (row: MarketRow, now: number) => `${isOld(row.readAt, now) ? "old price, " : ""}read ${ageWords(row.readAt, now)} ago`;

/** "N more stored markets trade it, with no price read": they are counted, never listed as a price. */
const unpricedWords = (n: number) =>
  n === 0 ? "" : ` ${String(n)} more stored ${n === 1 ? "market trades" : "markets trade"} it, with no price read.`;

/**
 * A picked good at the other stored markets of the system, and where to take it (meta#486). Mount it only once a good is
 * picked: it reads the system's stored markets, one cached answer for every good and place.
 */
export function Elsewhere({ system, good, exclude, waypoints, from, fromWords, sides, here, pricedHere }: {
  system: string;
  good: string;
  /** The market whose price the card already states, from its own read: never listed from this one. */
  exclude: string | undefined;
  waypoints: readonly HelmWaypoint[];
  from: string;
  fromWords: string;
  sides: readonly Side[];
  /** The price the card states for this side, when it states one. */
  here: Partial<Record<Side, number | undefined>>;
  /** The card's own market read has prices: the system's kept list, possibly older, must not deny that. */
  pricedHere: boolean;
}) {
  const query = useSystemMarketsQuery(system, { kept: true });
  const now = useNow();
  if (query.data === undefined) {
    return (
      <p className="lcars-elsewhere__note">
        Elsewhere: {query.isError ? `market prices not read. ${query.error.message}` : "looking up stored prices…"}
      </p>
    );
  }
  const { rows, unpriced, anyPrices } = elsewhereOf(query.data.markets, good, exclude);
  if (!anyPrices && !pricedHere) return <p className="lcars-elsewhere__note">Elsewhere: no market of {system} has stored prices.</p>;
  if (rows.length === 0) {
    return <p className="lcars-elsewhere__note">Elsewhere: no other market with a stored price trades it.{unpricedWords(unpriced)}</p>;
  }
  const distance = (symbol: string) => distanceUnits(waypoints, from, symbol);
  const whereWords = (side: Side, where: Where) => {
    if (where.here) {
      return `Where to go to ${side}: here, at ${cr(where.price)}. No other stored market ${side === "sell" ? "pays more" : "sells it for less"}.`;
    }
    const units = where.distance === null ? "" : ` · ${String(where.distance)} units ${fromWords}`;
    const old = isOld(where.row.readAt, now) ? ` · ${readWords(where.row, now)}` : "";
    return `Where to go to ${side}: ${where.row.symbol} ${side === "sell" ? "buys" : "sells"} at ${cr(where.price)}${units}${old}`;
  };
  return (
    <div className="lcars-elsewhere">
      <p className="lcars-elsewhere__note">Elsewhere:</p>
      <ul className="lcars-elsewhere__list" aria-label="Elsewhere">
        {rows.map((r) => (
          <li key={r.symbol}>
            {r.symbol} sells at {r.sellsAt === null ? "—" : cr(r.sellsAt)} · buys at {r.buysAt === null ? "—" : cr(r.buysAt)} ·{" "}
            <span className={isOld(r.readAt, now) ? "lcars-elsewhere__old" : undefined}>{readWords(r, now)}</span>
          </li>
        ))}
      </ul>
      {unpriced > 0 && <p className="lcars-elsewhere__note">{unpricedWords(unpriced).trim()}</p>}
      {sides.map((side) => {
        const where = whereToGo(side, rows, here[side], distance);
        return where === null ? null : <p key={side} className="lcars-elsewhere__where">{whereWords(side, where)}</p>;
      })}
    </div>
  );
}
