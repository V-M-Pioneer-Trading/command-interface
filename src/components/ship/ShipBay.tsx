import { useState } from "react";
import {
  useAgentQuery,
  useContractsQuery,
  useMarketQuery,
  useStoredShipyardQuery,
  useSystemWaypointsQuery,
} from "../../hooks/queries";
import { useCountdown } from "../../hooks/useCountdown";
import type { ShipActions } from "../../hooks/useShipActions";
import type { Ship } from "../../api/agentService";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { PillButton } from "../common/PillButton";
import { QueryState } from "../common/QueryState";
import { statusWhere } from "../common/statusWords";
import { CargoList } from "../shipDetail/CargoList";
import { RefineBar } from "../shipDetail/RefineBar";
import { MarketList } from "../shipDetail/MarketList";
import { SurveyList } from "../shipDetail/SurveyList";
import { dataOnly } from "./dataOnly";
import { HAND_COOLING_REASON, handDrawn, handReason } from "./handActions";
import { ShipControls } from "./ShipControls";
import { SystemsTab } from "./SystemsTab";
import { SHIP_TABS, type ShipTab } from "../../routing/route";
import "../shipDetail/ShipLists.css";


/** The ship at its waypoint: what it can do in this state, and the Market, Cargo and Systems tabs. Controls that cannot apply are not rendered. */
export function ShipBay({ ship, ships, actions, tab: openOn }: { ship: Ship; ships: readonly Ship[]; actions: ShipActions; /** The tab to open on (the route's); later clicks stay local. */ tab?: ShipTab | undefined }) {
  const { act, blocked, surveys } = actions;
  const [tab, setTab] = useState<ShipTab>(openOn ?? "market");

  // Cargo and cooldown come from the ships copy the screen already polls (meta#199): fleet-service answers a session only.
  const { cargo, cooldown } = ship;
  const waypointsQuery = useSystemWaypointsQuery(ship.nav.systemSymbol);
  const waypointData = waypointsQuery.data;
  const { data: contracts } = useContractsQuery();
  const { data: agent } = useAgentQuery();
  const cooling = useCountdown(cooldown.expiration) > 0;

  const status = ship.nav.status;
  const docked = status === "DOCKED";
  const orbiting = status === "IN_ORBIT";
  const inTransit = status === "IN_TRANSIT";
  const here = waypointData?.data.find((w) => w.symbol === ship.nav.waypointSymbol);
  // "pending" / "failed" = the waypoint list has not answered: not "no market", which is a fact only an answered list can
  // state. The same split as the Market tab's `QueryState` (`dataOnly`): a list already on screen stays answered when a later poll fails.
  const hasMarketplace =
    waypointData === undefined
      ? waypointsQuery.isError ? "failed" : "pending"
      : !!here?.traits.some((t) => t.symbol === "MARKETPLACE");
  const atMarket = docked && hasMarketplace === true;
  const marketQuery = useMarketQuery(ship.nav.waypointSymbol, { enabled: atMarket });

  // The yard's fee for the Systems tab: stored data only, read for a ship that is not under way at a waypoint known to have a shipyard.
  const shipyard = waypointData === undefined ? "unknown" : here?.traits.some((t) => t.symbol === "SHIPYARD") === true ? "yes" : "no";
  const { data: storedYard } = useStoredShipyardQuery(ship.nav.waypointSymbol, { enabled: !inTransit && shipyard === "yes" });

  // A ship under way carries its destination in `nav.waypointSymbol`: only ships that are not under way are "here".
  const sharing = inTransit
    ? []
    : ships.filter((s) => s.symbol !== ship.symbol && s.nav.status !== "IN_TRANSIT" && s.nav.waypointSymbol === ship.nav.waypointSymbol);

  const off = blocked !== null;
  const noFuelTank = ship.fuel.capacity === 0;
  const coolingReason = cooling ? HAND_COOLING_REASON : undefined;

  return (
    <Panel title={inTransit ? `Bound for ${ship.nav.waypointSymbol}` : `At ${ship.nav.waypointSymbol}`} accent="orange" className="lcars-ship__bay">
      {docked && (
        <div className="lcars-ship__actions">
          <span className="lcars-ship__label">At this dock</span>
          <PillButton
            accent="orange"
            disabled={off || noFuelTank}
            title={blocked ?? (noFuelTank ? "This ship has no fuel tank" : undefined)}
            onClick={() => { act({ kind: "refuel" }); }}
          >
            Refuel
          </PillButton>
        </div>
      )}
      {orbiting && (
        <>
          <div className="lcars-ship__actions">
            <span className="lcars-ship__label">In orbit</span>
            <PillButton accent="tan" disabled={off || cooling} title={blocked ?? coolingReason} onClick={() => { act({ kind: "survey" }); }}>
              Survey
            </PillButton>
            <PillButton accent="violet" disabled={off || cooling} title={blocked ?? coolingReason} onClick={() => { act({ kind: "extract" }); }}>
              Extract
            </PillButton>
          </div>
          <SurveyList
            surveys={surveys}
            disabled={off || cooling}
            reason={blocked ?? coolingReason}
            onExtract={(survey) => { act({ kind: "extractWithSurvey", survey }); }}
          />
        </>
      )}
      <ShipControls ship={ship} actions={actions} here={here} />
      {inTransit && <p className="lcars-ship__hint">{statusWhere("IN_TRANSIT")} {ship.nav.waypointSymbol}. Nothing to do here until it arrives.</p>}

      <JoinedButtons
        label="Ship tabs"
        options={SHIP_TABS}
        value={tab}
        onChange={setTab}
        labelOf={(t) =>
          t === "market" ? "Market" : t === "cargo" ? `Cargo ${String(cargo.units)}/${String(cargo.capacity)}` : "Systems"
        }
      />

      {tab === "market" &&
        (docked ? (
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
                      credits={agent?.credits}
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
        ))}
      {tab === "cargo" && handDrawn("refine", ship) && (
        <RefineBar
          reason={handReason("refine", { blocked, ship, cooling, here })}
          onRefine={(produce) => { act({ kind: "refine", produce }); }}
        />
      )}
      {tab === "cargo" && (
        <CargoList
          cargo={cargo}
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
      )}
      {tab === "systems" && <SystemsTab ship={ship} ships={ships} actions={actions} credits={agent?.credits} shipyard={shipyard} yard={storedYard} />}
    </Panel>
  );
}
