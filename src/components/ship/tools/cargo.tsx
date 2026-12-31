import { useState } from "react";
import { GoodName } from "../../common/GoodName";
import { useIsFetching, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { Panel } from "../../common/Panel";
import { MarketSupply } from "../../supply/MarketSupply";
import { PillButton } from "../../common/PillButton";
import { QueryState } from "../../common/QueryState";
import { contractGroups } from "../../contracts/contractView";
import { useStoredMarketsQuery } from "../../../hooks/queries";
import { useFocusAfterPick } from "../../../hooks/useFocusAfterPick";
import { supplyNote, useSupplyHold, useSupplyHoldRelease } from "../../../hooks/purchaseHold";
import { placeHref } from "../../../routing/route";
import { systemSymbolFromWaypoint } from "../../../utils/spaceTraders";
import { stillNeeded } from "../../../utils/construction";
import { queryKeys } from "../../../hooks/queryKeys";
import { useNow } from "../../../hooks/useNow";
import { dataOnly } from "../dataOnly";
import { offersFor, quoteFor, type CargoAction } from "../cargoTicket";
import type { ShipFacts } from "./facts";
import type { ToolProps, ToolRow } from "./types";

/** Cargo row: never dim (the hold is listed in every state); the subtitle says what the market part can do. */
// eslint-disable-next-line react-refresh/only-export-components -- the tool seam: a tool's pure `row` sits beside its `Middle`, and only dev hot reload cares
export function row({ ship, atMarket }: ShipFacts): ToolRow {
  const hold = `${String(ship.cargo.units)} of ${String(ship.cargo.capacity)} in the hold`;
  if (ship.nav.status === "IN_TRANSIT") return { subtitle: `${hold} · Under way: market needs a dock` };
  return { subtitle: atMarket ? `${hold} · market at ${ship.nav.waypointSymbol}` : hold };
}

const LABEL: Record<CargoAction, string> = { buy: "Buy", sell: "Sell", deliver: "Deliver", supply: "Supply", transfer: "Transfer", jettison: "Jettison" };
const ACCENT = { buy: "blue", sell: "green", deliver: "lavender", supply: "lavender", transfer: "blue", jettison: "red" } as const;
const UPDATING = "Updating the hold…";
const SUPPLY_HELD = "No clear answer to the last supply: the goods may be gone. Supply stays shut until the stored copy is reconciled, at least 135 s after.";

/** The queries one action leaves running: the ships read (the hold), and for a spend the agent read (the credits). */
interface Held {
  key: QueryKey;
  data: number;
  error: number;
}

const cr = (n: number) => `${String(n)}cr`;

export function Middle({ facts, actions }: ToolProps) {
  const { ship, waypointsQuery, waypointData, hasMarketplace, atMarket, marketQuery, credits, contracts, sharing } = facts;
  const { act, blocked } = actions;
  const queryClient = useQueryClient();
  const now = useNow();
  const docked = ship.nav.status === "DOCKED";
  const market = atMarket ? marketQuery.data ?? undefined : undefined;
  const inventory = (ship.cargo.inventory ?? []).filter((i) => i.units > 0);
  const free = ship.cargo.capacity - ship.cargo.units;

  // The ticket's state. `amount` null = the action's default (the whole stack for Jettison, else 1), so a new pick or a switch of action resets it by clearing it.
  const [picked, setPicked] = useState<string | null>(null);
  const [chosen, setChosen] = useState<CargoAction | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [contractId, setContractId] = useState("");
  const [targetShip, setTargetShip] = useState("");
  const [held, setHeld] = useState<Held[] | null>(null);
  const { picked: namedPicked, heading: headingOfPick } = useFocusAfterPick();

  // The construction site where the ship is (not one it flies to): its stored need, and after an unclear supply the hold.
  const siteAt = ship.nav.status === "IN_TRANSIT" ? undefined : ship.nav.waypointSymbol;
  const site = siteAt === undefined ? undefined : facts.construction.sites.get(siteAt);
  const heldAt = useSupplyHold();
  useSupplyHoldRelease(heldAt, () =>
    Promise.all([queryKeys.ships(), queryKeys.constructions()].map((queryKey) => queryClient.refetchQueries({ queryKey }, { throwOnError: true }))),
  );
  const doubted = heldAt === null && site?.state === "stored" && supplyNote() === `${siteAt ?? ""} ${site.site.readAt}`;

  // The pointer goes to the site that was supplied (one hold for all ships, so this ship may be somewhere else). With
  // nothing noted (a reload during the hold) only a ship at a site knows one.
  const pointAt = supplyNote()?.split(" ")[0] ?? (site === undefined ? undefined : siteAt);
  const pointSystem = systemSymbolFromWaypoint(pointAt);

  const marketOnly = (market?.tradeGoods ?? []).filter((g) => !inventory.some((i) => i.symbol === g.symbol));
  // A pick that left the list (all of it sold, jettisoned or moved) is no pick.
  const pick = picked !== null && (inventory.some((i) => i.symbol === picked) || marketOnly.some((g) => g.symbol === picked)) ? picked : null;
  const running = contractGroups(contracts ?? [], now).running;
  const o =
    pick === null
      ? null
      : offersFor({ good: pick, ship, hasMarketplace, market, running, otherShips: sharing, needed: stillNeeded(site, pick), blocked });
  const action = o === null ? null : o.offers.some((x) => x.action === chosen) ? chosen : o.preselected;
  const n = amount ?? (action === "jettison" && o !== null ? o.aboard : 1);
  const contractPicked = o?.deliverable.some((c) => c.id === contractId) === true;
  const shipPicked = sharing.some((s) => s.symbol === targetShip);
  const q =
    pick === null || o === null || action === null
      ? null
      : quoteFor({ action, amount: n, ship, tradeGood: o.tradeGood, credits, aboard: o.aboard, blocked, contractPicked, shipPicked, needed: stillNeeded(site, pick) });

  // The one read this tool causes itself: other markets as navigation-service stored them, only after a pick.
  const marketSymbols = (waypointData?.data ?? [])
    .filter((w) => w.traits.some((t) => t.symbol === "MARKETPLACE") && !(atMarket && w.symbol === ship.nav.waypointSymbol))
    .map((w) => w.symbol);
  const stored = useStoredMarketsQuery(marketSymbols, { enabled: pick !== null });
  const elsewhere = marketSymbols.flatMap((symbol, i) => {
    const g = stored[i]?.data?.tradeGoods?.find((t) => t.symbol === pick);
    return g === undefined ? [] : [`${symbol} sells at ${cr(g.purchasePrice)} · buys at ${cr(g.sellPrice)}`];
  });
  const lookingUp = stored.some((s) => s.isLoading);

  // After an action the next click waits for the re-read of the hold (and the credits) that the action started.
  const fetching = useIsFetching();
  const holding =
    fetching > 0 &&
    held?.some((h) => {
      const s = queryClient.getQueryState(h.key);
      return s?.dataUpdatedAt === h.data && s.errorUpdatedAt === h.error;
    }) === true;

  const choose = (symbol: string) => {
    setPicked(symbol);
    setChosen(null);
    setAmount(null);
    setContractId("");
    setTargetShip("");
  };
  const switchTo = (next: CargoAction) => {
    setChosen(next);
    setAmount(null);
    setContractId("");
    setTargetShip("");
  };
  const afterDone = (spend: boolean, also: QueryKey[] = []) => () => {
    setAmount(null);
    const keys: QueryKey[] = [queryKeys.ships(), ...(spend ? [queryKeys.agent()] : []), ...also];
    setHeld(
      keys.flatMap((key) => {
        const s = queryClient.getQueryState(key);
        return s?.fetchStatus === "fetching" ? [{ key, data: s.dataUpdatedAt, error: s.errorUpdatedAt }] : [];
      }),
    );
  };
  const send = () => {
    if (pick === null || action === null) return;
    const done = afterDone(action === "buy" || action === "sell", action === "supply" ? [queryKeys.construction(ship.nav.waypointSymbol)] : []);
    // A timed-out write may have landed: it waits for the same re-read as a success (the hook has started it).
    const timedOut = () => { done(); };
    if (action === "buy" || action === "sell") act({ kind: action, tradeSymbol: pick, units: n }, done, timedOut);
    else if (action === "deliver") act({ kind: "deliver", contractId, tradeSymbol: pick, units: n }, done, timedOut);
    else if (action === "supply") {
      if (site?.state === "stored") act({ kind: "supply", waypointSymbol: ship.nav.waypointSymbol, tradeSymbol: pick, units: n, siteReadAt: site.site.readAt }, done);
    }
    else if (action === "transfer") act({ kind: "transfer", targetShipSymbol: targetShip, tradeSymbol: pick, units: n }, done, timedOut);
    else act({ kind: "jettison", tradeSymbol: pick, units: n }, done, timedOut);
  };

  // The chosen offer's own reason is the last word: a button never enables what its offer disables.
  const offerReason = o?.offers.find((x) => x.action === action)?.reason;
  const reason = q === null ? undefined : (blocked ?? (action === "supply" && heldAt !== null ? SUPPLY_HELD : holding ? UPDATING : (q.reason ?? offerReason)));
  const label =
    action === null || pick === null
      ? ""
      : action === "jettison"
        ? `Jettison ${String(n)} ${pick} — lost for good`
        : `${LABEL[action]} ${String(n)} ${pick}${q?.total === undefined ? "" : ` · ${cr(q.total)}`}`;

  const rowOf = (symbol: string, units: number, pay: number | undefined, get: number | undefined) => (
    <li key={symbol}>
      <button
        type="button"
        className={`lcars-cargo__row${atMarket ? " has-prices" : ""}${pick === symbol ? " is-chosen" : ""}`}
        aria-pressed={pick === symbol}
        onClick={() => { choose(symbol); }}
      >
        <span className="lcars-cargo__good">
          <GoodName symbol={symbol} size={24} />
        </span>
        {atMarket && <span>{pay === undefined ? "–" : cr(pay)}</span>}
        {atMarket && <span>{get === undefined ? "–" : cr(get)}</span>}
        <span>{units === 0 ? "–" : units}</span>
      </button>
    </li>
  );

  return (
    <Panel title="Cargo" accent="orange" className="lcars-ship__bay">
      <div className="lcars-cargo">
        <div className="lcars-cargo__list">
          {atMarket && (
            <p className="lcars-cargo__head" aria-hidden="true">
              <span className="lcars-cargo__good">Good</span>
              <span>Sells at</span>
              <span>Buys at</span>
              <span>In hold</span>
            </p>
          )}
          <h3 className="lcars-cargo__title">
            In the hold · {ship.cargo.units} of {ship.cargo.capacity}
          </h3>
          {inventory.length === 0 ? (
            <p className="lcars-ship__hint">Cargo hold empty</p>
          ) : (
            <ul className="lcars-cargo__rows">
              {inventory.map((i) => {
                const g = market?.tradeGoods?.find((t) => t.symbol === i.symbol);
                return rowOf(i.symbol, i.units, g?.purchasePrice, g?.sellPrice);
              })}
            </ul>
          )}
          <p className="lcars-cargo__free">Free space: {Math.max(0, free)}</p>
          {docked && typeof hasMarketplace === "string" && (
            <QueryState query={dataOnly(waypointsQuery)} empty="Waypoints not loaded">
              {() => null}
            </QueryState>
          )}
          {atMarket && (
            <>
              <h3 className="lcars-cargo__title">Also on this market</h3>
              {/* The market's own read: a miss (nothing stored for a visitor) is "Not stored yet", never "No goods for sale here", which only an answered, empty list says. */}
              <QueryState query={dataOnly(marketQuery)} empty="Market not loaded">
                {(m) =>
                  m.tradeGoods === undefined ? (
                    <p className="lcars-ship__hint">No stored prices here</p>
                  ) : m.tradeGoods.length === 0 ? (
                    <p className="lcars-ship__hint">No goods for sale here</p>
                  ) : (
                    <ul className="lcars-cargo__rows">{marketOnly.map((g) => rowOf(g.symbol, 0, g.purchasePrice, g.sellPrice))}</ul>
                  )
                }
              </QueryState>
            </>
          )}
        </div>

        <div className="lcars-cargo__ticket" aria-label="Ticket">
          {!atMarket && hasMarketplace !== "pending" && hasMarketplace !== "failed" && (
            <p className="lcars-ship__hint">Buying and selling need a market dock.</p>
          )}
          {siteAt !== undefined && (heldAt !== null || doubted) && (
            <p className="lcars-ship__hint" role="status">
              {heldAt !== null ? SUPPLY_HELD : "The site may be out of date after the unanswered supply."}
              {pointAt !== undefined && pointSystem !== null && (
                <>
                  {" "}
                  {heldAt !== null ? "Then press" : "Press"} Read again on{" "}
                  <a className="lcars-system__link" href={placeHref(pointSystem, pointAt)}>the site's panel ›</a>
                </>
              )}
            </p>
          )}
          {siteAt !== undefined && site !== undefined && site.state !== "stored" && pick !== null && (o?.aboard ?? 0) > 0 && (
            <p className="lcars-ship__hint">
              {site.state === "loading" ? "Reading the construction site…" : "Construction site not read: what it needs is not known, so no Supply."}{" "}
              <a className="lcars-system__link" href={placeHref(ship.nav.systemSymbol, siteAt)}>Site panel ›</a>
            </p>
          )}
          {pick === null || o === null ? (
            <p className="lcars-ship__hint">Pick a good from the list.</p>
          ) : (
            <>
              <h3 className="lcars-cargo__title" ref={headingOfPick} tabIndex={-1}>
                <GoodName symbol={pick} size={48} />
              </h3>
              {o.notTradedHere && <p className="lcars-ship__hint">Not traded here</p>}
              {market !== undefined && (
                <MarketSupply
                  system={ship.nav.systemSymbol}
                  good={pick}
                  market={market}
                  pick={(symbol) => {
                    const name = <GoodName symbol={symbol} size={24} />;
                    return inventory.some((i) => i.symbol === symbol) || marketOnly.some((g) => g.symbol === symbol) ? (
                      <button type="button" className="lcars-supply__good" onClick={() => { namedPicked(); choose(symbol); }}>{name}</button>
                    ) : (
                      name
                    );
                  }}
                />
              )}
              <div role="group" aria-label="Action" className="lcars-cargo__actions">
                {o.offers.map((offer) => (
                  <button
                    key={offer.action}
                    type="button"
                    className={`lcars-pill-button lcars-accent-${ACCENT[offer.action]}${action === offer.action ? " is-chosen" : ""}`}
                    aria-pressed={action === offer.action}
                    disabled={offer.reason !== undefined}
                    title={offer.reason}
                    onClick={() => { switchTo(offer.action); }}
                  >
                    {LABEL[offer.action]}
                  </button>
                ))}
              </div>
              {action !== null && q !== null && (
                <>
                  {action === "deliver" && (
                    <select value={contractId} onChange={(e) => { setContractId(e.target.value); }}>
                      <option value="">Select contract...</option>
                      {o.deliverable.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  )}
                  {action === "transfer" && (
                    <select value={targetShip} onChange={(e) => { setTargetShip(e.target.value); }}>
                      <option value="">Select ship...</option>
                      {sharing.map((s) => (
                        <option key={s.symbol} value={s.symbol}>
                          {s.symbol}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="lcars-cargo__amount">
                    <PillButton accent="tan" disabled={q.max < 1} title="Fewer" ariaLabel="Fewer" onClick={() => { setAmount(Math.min(q.max, Math.max(1, n - 1))); }}>
                      −
                    </PillButton>
                    <input type="number" min={1} max={q.max} value={n} onChange={(e) => { setAmount(Number(e.target.value)); }} />
                    <PillButton accent="tan" disabled={q.max < 1} title="More" ariaLabel="More" onClick={() => { setAmount(Math.min(q.max, n + 1)); }}>
                      +
                    </PillButton>
                    <PillButton accent="tan" disabled={q.max < 1} onClick={() => { setAmount(1); }}>
                      1
                    </PillButton>
                    <PillButton accent="tan" disabled={q.max < 10} onClick={() => { setAmount(10); }}>
                      10
                    </PillButton>
                    <PillButton
                      accent="tan"
                      disabled={q.max < 1}
                      title={action === "buy" || action === "sell"
                          ? "At most this many per trade, as the hold, credits and market allow"
                          : action === "supply"
                            ? `${String(q.max)}: what the site still needs, at most what is aboard`
                            : `All ${String(q.max)} aboard`}
                      onClick={() => { setAmount(q.max); }}
                    >
                      Max
                    </PillButton>
                  </div>
                  {(action === "buy" || action === "sell") && (
                    <dl className="lcars-cargo__figures">
                      <dt>Price each</dt>
                      <dd>{q.price === undefined ? "–" : cr(q.price)}</dd>
                      <dt>Total</dt>
                      <dd>{q.total === undefined ? "–" : cr(q.total)}</dd>
                      <dt>Credits after</dt>
                      <dd>{q.creditsAfter === undefined ? "–" : cr(q.creditsAfter)}</dd>
                      <dt>Hold after</dt>
                      <dd>
                        {q.holdAfter} of {ship.cargo.capacity}
                      </dd>
                    </dl>
                  )}
                  {action !== "buy" && action !== "sell" && (
                    <p className="lcars-cargo__figures">
                      Hold after: {q.holdAfter} of {ship.cargo.capacity}
                    </p>
                  )}
                  <div className="lcars-cargo__go">
                    <PillButton accent={action === "jettison" ? "red" : "orange"} disabled={reason !== undefined} title={reason} onClick={send}>
                      {label}
                    </PillButton>
                    {action === "jettison" && (
                      <PillButton accent="tan" onClick={() => { setPicked(null); }}>
                        Cancel
                      </PillButton>
                    )}
                  </div>
                </>
              )}
              <p className="lcars-cargo__elsewhere">
                Elsewhere:{" "}
                {elsewhere.length > 0
                  ? elsewhere.join(" · ")
                  : lookingUp
                    ? "looking up stored prices…"
                    : "no stored prices at other markets"}
              </p>
            </>
          )}
        </div>
      </div>
    </Panel>
  );
}
