import type { Market } from "../../api/marketService";
import { useGoodHistoryQuery } from "../../hooks/queries";
import { useFocusAfterPick } from "../../hooks/useFocusAfterPick";
import { placeHref } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { shortSymbol } from "../../utils/spaceTraders";
import { GoodName } from "../common/GoodName";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { MadeFrom } from "../supply/MadeFrom";
import { UsedFor } from "../supply/UsedFor";
import { PriceChart } from "./PriceChart";
import { ageWords, extremes, goodRows, isOld, marketRows, type MarketRow } from "./tradingView";

const price = (value: number | null) => (value === null ? "—" : formatNumber(value));

/** One good across the stored markets: the goods with their market counts, and the card of the picked one. */
export function Prices({ system, markets, now, good, market, onGood, onMarket }: {
  system: string;
  markets: readonly Market[];
  now: number;
  good: string | null;
  market: string | null;
  onGood: (good: string) => void;
  onMarket: (waypoint: string) => void;
}) {
  const goods = goodRows(markets);
  // A good named by "Made from" may have no stored market here: it is shown all the same.
  const shown = good ?? undefined;
  const { picked: namedPicked, heading: headingOfPick } = useFocusAfterPick();
  const pick = (symbol: string) => (
    <button type="button" className="lcars-supply__good" onClick={() => { namedPicked(); onGood(symbol); }}>
      <GoodName symbol={symbol} size={24} />
    </button>
  );
  return (
    <div className="lcars-fleet__columns lcars-trading__columns">
      <Panel title="Goods" accent="tan" className="lcars-trading__goods-panel">
        <ul className="lcars-trading__list lcars-trading__scroll" aria-label="Goods">
          {goods.map((g) => (
            <li key={g.good}>
              <button type="button" className="lcars-trading__goodrow" aria-pressed={g.good === shown} onClick={() => { onGood(g.good); }}>
                <span className="lcars-trading__good"><GoodName symbol={g.good} size={24} /></span>
                <span>{g.markets} {g.markets === 1 ? "market" : "markets"}</span>
              </button>
            </li>
          ))}
        </ul>
      </Panel>
      <div className="lcars-trading__side lcars-trading__side--prices">
        {shown === undefined ? (
          <p className="lcars-trading__none">Pick a good to see its price at each market.</p>
        ) : (
          <GoodCard key={shown} headingRef={headingOfPick} system={system} good={shown} rows={marketRows(markets, shown)} now={now} market={market} onMarket={onMarket} />
        )}
      </div>
      {shown !== undefined && (
        <aside className="lcars-trading__made" aria-label="Supply chain">
          <span className="lcars-supply__label">Made from</span>
          <MadeFrom key={shown} system={system} good={shown} pick={pick} />
          <UsedFor system={system} good={shown} pick={pick} />
        </aside>
      )}
    </div>
  );
}

function GoodCard({ system, good, rows, now, market, onMarket, headingRef }: {
  headingRef: (element: HTMLElement | null) => void;
  system: string;
  good: string;
  rows: readonly MarketRow[];
  now: number;
  market: string | null;
  onMarket: (waypoint: string) => void;
}) {
  const history = useGoodHistoryQuery(system, good);
  const { cheapest, bestPaid } = extremes(rows);
  const picked = rows.find((r) => r.symbol === market) ?? rows[0];
  const shownPoints = history.data?.markets.find((m) => m.waypointSymbol === picked?.symbol)?.points ?? [];
  const values = shownPoints.flatMap((p) => [p.purchasePrice, p.sellPrice]);
  const at = (symbol: string) => shortSymbol(symbol, system);
  const places = (value: number, of: (r: MarketRow) => number | null) => rows.filter((r) => of(r) === value).map((r) => at(r.symbol)).join(", ");
  return (
    <section className="lcars-fleet__card lcars-trading__card" aria-label={`Prices of ${good}`}>
      <div className="lcars-fleet__card-head lcars-trading__good-head">
        <h3 className="lcars-trading__title" ref={headingRef} tabIndex={-1}><GoodName symbol={good} size={48} /></h3>
        <span className="lcars-trading__best">
          {cheapest !== null && `cheapest at ${places(cheapest, (r) => r.sellsAt)} · ${formatNumber(cheapest)}`}
          {cheapest !== null && bestPaid !== null && "   ·   "}
          {bestPaid !== null && `best paid at ${places(bestPaid, (r) => r.buysAt)} · ${formatNumber(bestPaid)}`}
        </span>
      </div>
      {rows.length === 0 && <p className="lcars-trading__none">No stored market of {system} trades it.</p>}
      {rows.length > 0 && <div className="lcars-trading__markets">
        <div className="lcars-trading__market lcars-trading__head" aria-hidden="true">
          <span>Market</span><span>Type</span><span>Sells at</span><span>Buys at</span><span>Read</span>
        </div>
        {rows.map((r) => (
          <button key={r.symbol} type="button" className="lcars-trading__market" aria-pressed={r === picked} onClick={() => { onMarket(r.symbol); }}>
            <b>{at(r.symbol)}</b>
            <span className="lcars-trading__type">{r.type ?? "—"}</span>
            <b data-label="sells at" className={r.sellsAt !== null && r.sellsAt === cheapest ? "lcars-trading__gain" : undefined}>{price(r.sellsAt)}</b>
            <b data-label="buys at" className={r.buysAt !== null && r.buysAt === bestPaid ? "lcars-trading__gain" : undefined}>{price(r.buysAt)}</b>
            <span className={isOld(r.readAt, now) ? "lcars-trading__old" : undefined} data-label="ago">{ageWords(r.readAt, now)}</span>
          </button>
        ))}
      </div>}
      {picked && (
        <>
          <div className="lcars-trading__history">
            <p><span>{good} at {at(picked.symbol)}</span><span>{values.length > 0 && `low ${formatNumber(Math.min(...values))} · high ${formatNumber(Math.max(...values))} · `}since the last reset</span></p>
            <QueryState query={history}>
              {(read) => {
                const series = read.markets.find((m) => m.waypointSymbol === picked.symbol);
                const points = series?.points ?? [];
                return (
                  <>
                    <PriceChart
                      extremes
                      name={`${good} at ${at(picked.symbol)}`}
                      lines={[
                        { label: "Sells at", tone: "buy", until: series?.lastSeenAt, points: points.map((p) => ({ at: p.at, value: p.purchasePrice })) },
                        { label: "Buys at", tone: "sell", until: series?.lastSeenAt, points: points.map((p) => ({ at: p.at, value: p.sellPrice })) },
                      ]}
                    />
                    {read.truncated && <p>Older changes are left out: the history was cut.</p>}
                  </>
                );
              }}
            </QueryState>
          </div>
          <a className="lcars-trading__action lcars-trading__action--alone" href={placeHref(system, picked.symbol)}>Show this market on the map ›</a>
        </>
      )}
    </section>
  );
}
