import { useState } from "react";
import type { Waypoint } from "../../api/navigationService";
import { WaypointTrade } from "../map/WaypointTrade";
import { ShipyardTab } from "../shipyard/ShipyardTab";

type Tab = "market" | "shipyard";

/**
 * What a waypoint offers, in the waypoint panel: Market (`WaypointTrade`) and Shipyard (`ShipyardTab`). A waypoint with
 * one of them shows it with no tab row, one with neither shows nothing, one with both a tab row, Market first.
 * The Shipyard body mounts on its first open (the yard is read then, never before: not on a pick, a hover or the
 * system load) and, like Market, stays mounted and `hidden` after that, so toggling re-reads nothing and keeps the
 * loaded market, the chosen type and an open Confirm. The yard is only ever read for a waypoint with the SHIPYARD
 * trait. Mount it with `key={waypoint.symbol}`, so another waypoint drops all of that.
 */
export function WaypointTabs({ waypoint }: { waypoint: Waypoint }) {
  const [tab, setTab] = useState<Tab>("market");
  const [yardOpened, setYardOpened] = useState(false);
  const hasMarket = waypoint.traits.some((t) => t.symbol === "MARKETPLACE");
  const hasYard = waypoint.traits.some((t) => t.symbol === "SHIPYARD");

  if (hasYard && !hasMarket) return <ShipyardTab symbol={waypoint.symbol} />;
  if (!hasYard) return hasMarket ? <WaypointTrade waypoint={waypoint} /> : null;

  const open = (next: Tab) => {
    setTab(next);
    if (next === "shipyard") setYardOpened(true);
  };
  return (
    <>
      <div role="tablist" aria-label="Waypoint" className="lcars-system__tabs">
        {(["market", "shipyard"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className="lcars-system__tab"
            onClick={() => { open(t); }}
          >
            {t === "market" ? "Market" : "Shipyard"}
          </button>
        ))}
      </div>
      <div hidden={tab !== "market"}>
        <WaypointTrade waypoint={waypoint} />
      </div>
      {yardOpened && (
        <div hidden={tab !== "shipyard"}>
          <ShipyardTab symbol={waypoint.symbol} />
        </div>
      )}
    </>
  );
}
