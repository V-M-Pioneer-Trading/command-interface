import { Panel } from "../../common/Panel";
import { QueryState } from "../../common/QueryState";
import { CargoList } from "../../shipDetail/CargoList";
import { MarketList } from "../../shipDetail/MarketList";
import { dataOnly } from "../dataOnly";
import type { ShipFacts } from "./facts";
import type { ToolProps, ToolRow } from "./types";
import "../../shipDetail/ShipLists.css";

/** Cargo row: never dim (the hold is listed in every state); the subtitle says what the market part can do. */
// eslint-disable-next-line react-refresh/only-export-components -- the tool seam: a tool's pure `row` sits beside its `Middle`, and only dev hot reload cares
export function row({ ship, atMarket }: ShipFacts): ToolRow {
  const hold = `${String(ship.cargo.units)} of ${String(ship.cargo.capacity)} in the hold`;
  if (ship.nav.status === "IN_TRANSIT") return { subtitle: `${hold} · Under way: market needs a dock` };
  return { subtitle: atMarket ? `${hold} · market at ${ship.nav.waypointSymbol}` : hold };
}

/** Today's Market tab over today's Cargo tab, until the Cargo part lands. */
export function Middle({ facts, actions }: ToolProps) {
  const { ship, waypointsQuery, hasMarketplace, atMarket, marketQuery, credits, contracts, sharing } = facts;
  const { act, blocked } = actions;
  const docked = ship.nav.status === "DOCKED";
  const inTransit = ship.nav.status === "IN_TRANSIT";
  const off = blocked !== null;
  return (
    <Panel title="Cargo" accent="orange" className="lcars-ship__bay">
      {docked ? (
        <QueryState query={dataOnly(waypointsQuery)} empty="Waypoints not loaded">
          {() =>
            atMarket ? (
              // The market's own read: a miss (nothing stored for a visitor) is "Not stored yet", never "No goods for sale
              // here", which only an answered, empty list says. A list on screen stays through a failed poll.
              <QueryState query={dataOnly(marketQuery)} empty="Market not loaded">
                {(market) => (
                  <MarketList
                    market={market}
                    docked={docked}
                    credits={credits}
                    busy={off}
                    blockedReason={blocked}
                    onBuy={(tradeSymbol, units) => { act({ kind: "buy", tradeSymbol, units }); }}
                  />
                )}
              </QueryState>
            ) : (
              <p className="lcars-ship__hint">No market here</p>
            )
          }
        </QueryState>
      ) : (
        <p className="lcars-ship__hint">Dock at a market to trade</p>
      )}
      <CargoList
        cargo={ship.cargo}
        docked={docked}
        hasMarketplace={hasMarketplace}
        currentWaypointSymbol={ship.nav.waypointSymbol}
        contracts={contracts}
        otherShipsAtWaypoint={sharing}
        busy={off}
        blockedReason={blocked}
        inTransit={inTransit}
        onSell={(tradeSymbol, units) => { act({ kind: "sell", tradeSymbol, units }); }}
        onDeliver={(contractId, tradeSymbol, units) => { act({ kind: "deliver", contractId, tradeSymbol, units }); }}
        onTransfer={(targetShipSymbol, tradeSymbol, units) => { act({ kind: "transfer", targetShipSymbol, tradeSymbol, units }); }}
        onJettison={(tradeSymbol, units) => { act({ kind: "jettison", tradeSymbol, units }); }}
      />
    </Panel>
  );
}
