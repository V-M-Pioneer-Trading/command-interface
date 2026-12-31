import type { Opportunity, SystemOpportunities } from "../../api/marketService";
import type { ShipTask } from "../../api/automationService";
import { useGoodHistoryQuery } from "../../hooks/queries";
import { placeHref, shipHref } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { shortSymbol } from "../../utils/spaceTraders";
import { GoodName } from "../common/GoodName";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { PriceChart } from "./PriceChart";
import { ageWords, batchOf, flownBy, hasOldPrice, isOld, opportunityKey, rowState } from "./tradingView";

const gain = (value: number) => `+ ${formatNumber(value)}`;

/** The list, best first as the service answers it, and the card of the picked row; no row is picked on opening. */
export function Opportunities({ system, read, tasks, now, picked, onPick, onPrices }: {
  system: string;
  read: SystemOpportunities;
  tasks: readonly ShipTask[] | undefined;
  now: number;
  picked: string | null;
  onPick: (key: string) => void;
  onPrices: (good: string) => void;
}) {
  const shown = read.opportunities.find((r) => opportunityKey(r) === picked);
  const shipsOf = (row: Opportunity) => (tasks === undefined ? undefined : flownBy(row, tasks));
  return (
    <div className="lcars-fleet__columns lcars-trading__columns">
      <Panel title="Buy at one market, sell at another · best first" accent="green" className="lcars-trading__list-panel">
        <div className="lcars-trading__row lcars-trading__head" aria-hidden="true">
          <span>Good</span>
          <span>From → to</span>
          <span>Per unit</span>
          <span>Per batch</span>
          <span>State</span>
        </div>
        <div className="lcars-trading__scroll">
          <ul className="lcars-trading__list" aria-label="Opportunities">
            {read.opportunities.map((row) => {
              const key = opportunityKey(row);
              return (
                <li key={key}>
                  <button
                    type="button"
                    className={`lcars-trading__row${hasOldPrice(row, now) ? " lcars-trading__row--old" : ""}`}
                    aria-pressed={key === picked}
                    onClick={() => { onPick(key); }}
                  >
                    <span className="lcars-trading__good"><GoodName symbol={row.good} size={24} /></span>
                    <span className="lcars-trading__path">{shortSymbol(row.buyWaypointSymbol, system)} → {shortSymbol(row.sellWaypointSymbol, system)}</span>
                    <b className="lcars-trading__gain" data-label="per unit">{gain(row.difference)}</b>
                    <span data-label="per batch">{gain(row.difference * batchOf(row))}</span>
                    <State words={rowState(row, shipsOf(row), now)} />
                  </button>
                </li>
              );
            })}
          </ul>
          {read.truncated && <p className="lcars-trading__foot">The service left some out: these are the best of more.</p>}
          <p className="lcars-trading__foot">
            A row is a fact about prices, not a plan: what a ship would earn depends on its hold, its speed and where it is. A dim row has a price older than 30 min.
          </p>
        </div>
      </Panel>
      <div className="lcars-trading__side">
        {shown ? (
          <OpportunityCard key={opportunityKey(shown)} system={system} row={shown} ships={shipsOf(shown)} now={now} onPrices={onPrices} />
        ) : (
          <p className="lcars-trading__none">Pick a row to see both prices and their history.</p>
        )}
      </div>
    </div>
  );
}

/** An old price is the warning, a flown row the good news; "free" and "—" stay quiet. */
function State({ words }: { words: string }) {
  const tone = words.includes("old price") ? " lcars-trading__old" : words === "flown" ? " lcars-trading__gain" : "";
  return <span className={`lcars-trading__state${tone}`}>{words}</span>;
}

function Price({ label, value, readAt, now }: { label: string; value: number; readAt: string; now: number }) {
  return (
    <div className="lcars-trading__price">
      <span>{label}</span>
      <b>{formatNumber(value)}</b>
      <span className={isOld(readAt, now) ? "lcars-trading__old" : undefined}>read {ageWords(readAt, now)} ago</span>
    </div>
  );
}

function OpportunityCard({ system, row, ships, now, onPrices }: {
  system: string;
  row: Opportunity;
  ships: readonly string[] | undefined;
  now: number;
  onPrices: (good: string) => void;
}) {
  const history = useGoodHistoryQuery(system, row.good);
  const from = shortSymbol(row.buyWaypointSymbol, system);
  const to = shortSymbol(row.sellWaypointSymbol, system);
  const batch = batchOf(row);
  const old = hasOldPrice(row, now);
  const series = (waypoint: string) => history.data?.markets.find((m) => m.waypointSymbol === waypoint);
  const bought = series(row.buyWaypointSymbol);
  const sold = series(row.sellWaypointSymbol);
  return (
    <section className="lcars-fleet__card lcars-trading__card" aria-label="Opportunity">
      <div className="lcars-fleet__card-head">
        <h3 className="lcars-trading__title"><GoodName symbol={row.good} size={48} /></h3>
        <b className="lcars-trading__gain">{gain(row.difference)} cr</b>
      </div>
      <div className="lcars-trading__prices">
        <Price label={`Buy at ${from}`} value={row.purchasePrice} readAt={row.buyReadAt} now={now} />
        <Price label={`Sell at ${to}`} value={row.sellPrice} readAt={row.sellReadAt} now={now} />
      </div>
      <div className="lcars-trading__history">
        <p><span>Both prices on one scale · since the last reset</span>{bought?.points.length && sold?.points.length ? <span>the gap is the profit per unit</span> : null}</p>
        <QueryState query={history}>
          {(read) => (
            <>
              <PriceChart
                name={`${row.good}, ${from} to ${to}`}
                lines={[
                  { label: `Sell at ${to}`, tone: "sell", until: sold?.lastSeenAt, points: (sold?.points ?? []).map((p) => ({ at: p.at, value: p.sellPrice })) },
                  { label: `Buy at ${from}`, tone: "buy", until: bought?.lastSeenAt, points: (bought?.points ?? []).map((p) => ({ at: p.at, value: p.purchasePrice })) },
                ]}
              />
              {read.truncated && <p>Older changes are left out: the history was cut.</p>}
            </>
          )}
        </QueryState>
      </div>
      <dl className="lcars-routes__lines">
        <div><dt>One batch</dt><dd>{formatNumber(batch)} units · {gain(row.difference * batch)} cr</dd></div>
        <div><dt>Costs to buy a batch</dt><dd>{formatNumber(row.purchasePrice * batch)} cr</dd></div>
        {row.buyTradeVolume !== row.sellTradeVolume && (
          <div><dt>Traded at a time</dt><dd>buy {formatNumber(row.buyTradeVolume)} · sell {formatNumber(row.sellTradeVolume)}</dd></div>
        )}
        <div><dt>Distance</dt><dd>{row.distance === undefined ? "—" : `${formatNumber(Math.round(row.distance))} units`}</dd></div>
        <div><dt>Prices</dt><dd className={old ? "lcars-trading__old" : "lcars-trading__gain"}>{old ? "too old to trade on" : "fresh enough"}</dd></div>
      </dl>
      {ships?.length ? (
        ships.map((ship) => (
          <a key={ship} className="lcars-trading__ship" href={shipHref(ship)}>Flown by {ship} ›</a>
        ))
      ) : ships && old ? (
        <p>No ship flies it: a price is older than 30 min.</p>
      ) : ships ? (
        <p>No ship flies it.</p>
      ) : (
        <p>Not known whether a ship flies it: the task read has not answered.</p>
      )}
      <div className="lcars-trading__actions">
        <button type="button" className="lcars-trading__action lcars-trading__action--prices" onClick={() => { onPrices(row.good); }}>Prices of this good ›</button>
        <a className="lcars-trading__action" href={placeHref(system, row.buyWaypointSymbol)}>Show on map ›</a>
      </div>
    </section>
  );
}
