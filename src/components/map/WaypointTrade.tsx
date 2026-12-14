import { useState } from "react";
import { NotStoredError } from "../../api/client";
import { navigationService } from "../../api/navigationService";
import type { Market, Waypoint } from "../../api/navigationService";
import { PillButton } from "../common/PillButton";
import { useAlerts } from "../../context/AlertContext";
import { shipyardHref } from "../../routing/route";
import "./SystemCanvas.css";

/**
 * A waypoint's market, for the System map's waypoint panel: the Market button its traits allow (read on click only,
 * navigation-service may fetch live) and the goods. A waypoint with a shipyard also gets a link to the Shipyard
 * section, which is the one place a ship is bought.
 */
export function WaypointTrade({ waypoint }: { waypoint: Waypoint }) {
  const [market, setMarket] = useState<Market | null>(null);
  const [loading, setLoading] = useState(false);
  const [notStored, setNotStored] = useState<string | null>(null);
  const { pushAlert } = useAlerts();

  const traitSymbols = waypoint.traits.map((t) => t.symbol);
  const hasMarket = traitSymbols.includes("MARKETPLACE");
  const hasShipyard = traitSymbols.includes("SHIPYARD");

  const loadMarket = async () => {
    setLoading(true);
    try {
      setNotStored(null);
      setMarket(await navigationService.getMarket(waypoint.symbol));
    } catch (err) {
      // Nothing stored for a visitor: the one neutral note, not an error alert.
      if (err instanceof NotStoredError) setNotStored(err.message);
      else pushAlert((err instanceof Error && err.message) || "Failed to load market");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="lcars-waypoint-trade__actions">
        {hasMarket && (
          <PillButton accent="blue" onClick={() => { void loadMarket(); }} disabled={loading}>
            {loading ? "Loading..." : "Market"}
          </PillButton>
        )}
        {hasShipyard && (
          <a className="lcars-waypoint-trade__link" href={shipyardHref(waypoint.symbol)}>Shipyard ›</a>
        )}
      </div>
      {notStored !== null && <p className="lcars-waypoint-trade__none">{notStored}</p>}
      {market &&
        ((market.tradeGoods ?? []).length === 0 ? (
          <p className="lcars-waypoint-trade__none">No prices yet</p>
        ) : (
          <ul className="lcars-waypoint-trade__list">
            {(market.tradeGoods ?? []).map((g) => (
              <li key={g.symbol}>
                {g.symbol} — sell {g.sellPrice} / buy {g.purchasePrice}
              </li>
            ))}
          </ul>
        ))}
    </>
  );
}
