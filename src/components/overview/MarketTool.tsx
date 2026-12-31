import { useState } from "react";
import { GoodName } from "../common/GoodName";
import { NotStoredError } from "../../api/client";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { useStoredMarketsQuery } from "../../hooks/queries";
import { useFocusAfterPick } from "../../hooks/useFocusAfterPick";
import { shipHref } from "../../routing/route";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { PillButton } from "../common/PillButton";
import { MarketSupply } from "../supply/MarketSupply";
import { goodsOf, elsewhereWords, priceWords, shipsWithGood, type GoodRow } from "./placeTool";
import "./PlaceTools.css";

const wordsOf = (symbol: string) => {
  const words = symbol.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * The Market tool of a picked place, in the middle of Overview: the goods in a list only as wide as its content, beside
 * it the card of the picked good (both prices, the same good at the other markets we have stored, and a link to the
 * Cargo tool of one of our ships docked here that holds it). Nothing is bought or sold here. Mount it only while it
 * shows: mounting is the one read of this market (the stored one, no token, a miss is "never read"), and the other
 * markets are read only once a good is picked, never on opening.
 */
export function MarketTool({ waypoint, waypoints, ships }: { waypoint: Waypoint; waypoints: readonly Waypoint[]; ships: readonly Ship[] | undefined }) {
  const [picked, setPicked] = useState<string | null>(null);
  const { picked: namedPicked, heading: headingOfPick } = useFocusAfterPick();
  const [read] = useStoredMarketsQuery([waypoint.symbol], { enabled: true });
  const others = waypoints.filter((w) => w.symbol !== waypoint.symbol && w.traits.some((t) => t.symbol === "MARKETPLACE")).map((w) => w.symbol);
  const stored = useStoredMarketsQuery(others, { enabled: picked !== null });

  if (read === undefined || read.isPending) return <p className="lcars-place-tool__note">Reading the stored market…</p>;
  if (read.isError) {
    const notStored = read.error instanceof NotStoredError;
    return (
      <div className={notStored ? "lcars-place-tool__note" : "lcars-query-state lcars-query-state--error"}>
        <p>{notStored ? "This market was never read. No price is known." : read.error.message}</p>
        <PillButton accent="blue" disabled={read.isFetching} onClick={() => { void read.refetch(); }}>Read again</PillButton>
      </div>
    );
  }

  const goods = goodsOf(read.data);
  const good: GoodRow | undefined = goods.find((g) => g.symbol === picked);
  const elsewhere = others.flatMap((symbol, i) => elsewhereWords(symbol, goodsOf(stored[i]?.data ?? { symbol }).find((g) => g.symbol === picked)));
  const lookingUp = stored.some((s) => s.isLoading);
  const aboard = picked === null ? [] : shipsWithGood(ships ?? [], waypoint.symbol, picked);
  const priced = goods.some((g) => g.pay !== undefined);

  return (
    <div className="lcars-place-tool__market">
      <section className="lcars-place-tool__goods" aria-label="Goods">
        {goods.length === 0 ? (
          <p className="lcars-place-tool__note">The market lists no goods.</p>
        ) : (
          <>
            {!priced && <p className="lcars-place-tool__note">No prices stored: they need a ship docked here.</p>}
            <ul className="lcars-place-tool__list">
              {goods.map((g) => (
                <li key={g.symbol}>
                  <button type="button" className="lcars-place-tool__good" aria-pressed={g.symbol === picked} onClick={() => { setPicked(g.symbol); }}>
                    <span>
                      <GoodName symbol={g.symbol} size={24}>{wordsOf(g.symbol)}</GoodName>
                    </span>
                    <span>{g.pay === undefined ? "—" : String(g.pay)}</span>
                    <span>{g.get === undefined ? "—" : String(g.get)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="lcars-place-tool__legend">Columns: good · sells at · buys at</p>
          </>
        )}
      </section>
      {good !== undefined && (
        <section className="lcars-place-tool__card" aria-label={`${wordsOf(good.symbol)} card`}>
          <h3 className="lcars-place-tool__card-title" ref={headingOfPick} tabIndex={-1}>
            <GoodName symbol={good.symbol} size={48}>{wordsOf(good.symbol)}</GoodName>
          </h3>
          {good.pay === undefined ? (
            <p>Prices need a ship docked here.</p>
          ) : (
            <>
              <p>{priceWords(good).pay}</p>
              <p>{priceWords(good).get}</p>
            </>
          )}
          <p className="lcars-place-tool__elsewhere">
            Elsewhere: {elsewhere.length > 0 ? elsewhere.join(" · ") : lookingUp ? "looking up stored prices…" : "no stored prices at other markets"}
          </p>
          <MarketSupply
            system={systemSymbolFromWaypoint(waypoint.symbol) ?? ""}
            good={good.symbol}
            market={read.data}
            pick={(symbol) => {
              const name = <GoodName symbol={symbol} size={24}>{wordsOf(symbol)}</GoodName>;
              return goods.some((g) => g.symbol === symbol) ? (
                <button type="button" className="lcars-supply__good" onClick={() => { namedPicked(); setPicked(symbol); }}>{name}</button>
              ) : (
                name
              );
            }}
          />
          {aboard.map((s) => (
            <p key={s.symbol}>
              <a href={shipHref(s.symbol, "cargo")}>{s.symbol}: open its cargo ›</a>
            </p>
          ))}
        </section>
      )}
    </div>
  );
}
