import { useSelection } from "../../context/SelectionContext";
import {
  useShipsQuery,
  useCooldownQuery,
  useCargoQuery,
  useSystemWaypointsQuery,
  useMarketQuery,
  useAgentQuery,
  useContractsQuery,
} from "../../hooks/queries";
import { useShipActions } from "../../hooks/useShipActions";
import { FLIGHT_MODES } from "../../api/fleetService";
import { shipHref } from "../../routing/route";
import { Panel } from "../common/Panel";
import { PillButton } from "../common/PillButton";
import { JoinedButtons } from "../common/JoinedButtons";
import { StatusPill } from "../common/StatusPill";
import { CooldownTimer } from "./CooldownTimer";
import { TransitTimer } from "./TransitTimer";
import { CargoList } from "./CargoList";
import { MarketList } from "./MarketList";
import { SurveyList } from "./SurveyList";
import { NavigatePicker } from "./NavigatePicker";
import "./ShipDetailPanel.css";

export function ShipDetailPanel() {
  const { selectedShipSymbol } = useSelection();
  const { data: ships } = useShipsQuery();
  const { data: contracts } = useContractsQuery();
  const ship = ships?.find((s) => s.symbol === selectedShipSymbol);

  const { data: cooldownResp } = useCooldownQuery(selectedShipSymbol);
  const { data: cargo } = useCargoQuery(selectedShipSymbol);
  const { data: waypointData } = useSystemWaypointsQuery(ship?.nav.systemSymbol);
  const { data: agent } = useAgentQuery();
  const cooldown = cooldownResp?.data;

  const status = ship?.nav.status;
  const isDocked = status === "DOCKED";
  const currentWaypoint = waypointData?.data.find((w) => w.symbol === ship?.nav.waypointSymbol);
  const hasMarketplace = !!currentWaypoint?.traits.some((t) => t.symbol === "MARKETPLACE");
  const { data: market } = useMarketQuery(ship?.nav.waypointSymbol, {
    enabled: isDocked && hasMarketplace,
  });

  const { act, blocked, pending, surveys } = useShipActions(selectedShipSymbol);
  // The ship's actions are off for a missing scope, a signed-out visitor and while one action runs.
  const off = blocked !== null;

  if (!selectedShipSymbol || !ship) {
    return (
      <Panel title="Ship Detail" accent="tan" className="lcars-ship-detail">
        <div className="lcars-ship-detail__empty">Select a ship from the fleet list</div>
      </Panel>
    );
  }

  // eslint-disable-next-line react-hooks/purity -- a render-time snapshot of the clock is the point: the cooldown query polls every 5 s and re-renders this panel, and an expired cooldown only re-enables a button. Moving it into state or an effect would add a render and a timer for no visible gain.
  const hasCooldown = !!cooldown?.expiration && new Date(cooldown.expiration).getTime() > Date.now();
  const isOrbiting = status === "IN_ORBIT";
  const otherShipsAtWaypoint = (ships ?? []).filter(
    (s) => s.symbol !== ship.symbol && s.nav.waypointSymbol === ship.nav.waypointSymbol
  );

  return (
    <Panel title={ship.symbol} accent="tan" className="lcars-ship-detail">
      <div className="lcars-ship-detail__status-row">
        <StatusPill status={status} />
        <span>{ship.nav.waypointSymbol}</span>
        <CooldownTimer cooldown={cooldown} />
        <TransitTimer nav={ship.nav} />
        <a className="lcars-ship-detail__open" href={shipHref(ship.symbol)}>Open ship</a>
      </div>

      <div className="lcars-ship-detail__flight-mode">
        <JoinedButtons
          label="Flight mode"
          options={FLIGHT_MODES}
          value={FLIGHT_MODES.find((m) => m === ship.nav.flightMode) ?? "CRUISE"}
          disabled={off}
          onChange={(flightMode) => { act({ kind: "flightMode", flightMode }); }}
        />
      </div>

      <div className="lcars-ship-detail__stats">
        <span>FUEL {ship.fuel.current}/{ship.fuel.capacity}</span>
        <span>
          CARGO {cargo?.units ?? ship.cargo.units}/{cargo?.capacity ?? ship.cargo.capacity}
        </span>
      </div>

      <div className="lcars-ship-detail__actions">
        <PillButton accent="blue" disabled={!isDocked || off} onClick={() => { act({ kind: "orbit" }); }}>
          Orbit
        </PillButton>
        <PillButton accent="green" disabled={!isOrbiting || off} onClick={() => { act({ kind: "dock" }); }}>
          Dock
        </PillButton>
        <PillButton
          accent="orange"
          disabled={!isDocked || off || ship.fuel.capacity === 0}
          title={ship.fuel.capacity === 0 ? "This ship has no fuel tank" : undefined}
          onClick={() => { act({ kind: "refuel" }); }}
        >
          Refuel
        </PillButton>
      </div>

      <NavigatePicker
        systemSymbol={ship.nav.systemSymbol}
        disabled={!isOrbiting || off}
        isNavigating={pending === "navigate"}
        onNavigate={(waypointSymbol) => { act({ kind: "navigate", waypointSymbol }); }}
      />

      <div className="lcars-ship-detail__actions">
        <PillButton
          accent="tan"
          disabled={!isOrbiting || hasCooldown || off}
          onClick={() => { act({ kind: "survey" }); }}
        >
          Survey
        </PillButton>
        <PillButton
          accent="violet"
          disabled={!isOrbiting || hasCooldown || off}
          onClick={() => { act({ kind: "extract" }); }}
        >
          Extract
        </PillButton>
      </div>

      <SurveyList
        surveys={surveys}
        disabled={!isOrbiting || hasCooldown || off}
        onExtract={(survey) => { act({ kind: "extractWithSurvey", survey }); }}
      />

      <h3 className="lcars-ship-detail__subheading">Cargo</h3>
      <CargoList
        cargo={cargo}
        docked={isDocked}
        hasMarketplace={hasMarketplace}
        currentWaypointSymbol={ship.nav.waypointSymbol}
        contracts={contracts}
        otherShipsAtWaypoint={otherShipsAtWaypoint}
        busy={off}
        onSell={(tradeSymbol, units) => { act({ kind: "sell", tradeSymbol, units }); }}
        onDeliver={(contractId, tradeSymbol, units) => { act({ kind: "deliver", contractId, tradeSymbol, units }); }}
        onTransfer={(targetShipSymbol, tradeSymbol, units) => {
          act({ kind: "transfer", targetShipSymbol, tradeSymbol, units });
        }}
      />

      {isDocked && hasMarketplace && (
        <>
          <h3 className="lcars-ship-detail__subheading">Market</h3>
          <MarketList
            market={market}
            docked={isDocked}
            credits={agent?.credits}
            busy={off}
            onBuy={(tradeSymbol, units) => { act({ kind: "buy", tradeSymbol, units }); }}
          />
        </>
      )}
    </Panel>
  );
}
