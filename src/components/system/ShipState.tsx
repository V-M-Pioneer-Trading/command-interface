import type { Ship } from "../../api/agentService";
import type { Market } from "../../api/navigationService";
import type { ShipActions } from "../../hooks/useShipActions";
import { shortSymbol } from "../../utils/spaceTraders";
import { PillButton } from "../common/PillButton";
import { statusWhere } from "../common/statusWords";
import { DockSwitch } from "../ship/DockSwitch";
import { TransitTimer } from "../shipDetail/TransitTimer";

/** One market unit of FUEL fills 100 units of a ship's tank (the game's refuel rule). */
const TANK_UNITS_PER_MARKET_UNIT = 100;

/** "Refuel · 71 fuel · 72 cr": what the stored market of this place says, never a fresh game read. */
function refuelWords(ship: Ship, market: Market | undefined, marketAnswered: boolean, hasMarket: boolean): string {
  const units = ship.fuel.capacity - ship.fuel.current;
  if (units <= 0) return "Refuel";
  const words = `Refuel · ${String(units)} fuel`;
  if (!hasMarket) return words;
  const price = market?.tradeGoods?.find((g) => g.symbol === "FUEL")?.purchasePrice;
  if (price !== undefined) return `${words} · ${(Math.ceil(units / TANK_UNITS_PER_MARKET_UNIT) * price).toLocaleString()} cr`;
  return marketAnswered ? `${words} · price not read yet` : words;
}

/** The ship's state as one large sentence with the one switch that applies; docked, Refuel under it (the Ship screen's gates). */
export function ShipState({
  ship,
  actions,
  market,
  marketAnswered,
  hasMarket,
}: {
  ship: Ship;
  actions: ShipActions;
  market: Market | undefined;
  marketAnswered: boolean;
  hasMarket: boolean;
}) {
  const { act, blocked } = actions;
  const status = ship.nav.status;
  const transit = status === "IN_TRANSIT";
  const there = transit ? ship.nav.route.destination.symbol : ship.nav.waypointSymbol;
  const noFuelTank = ship.fuel.capacity === 0;
  const tone = transit ? "transit" : status === "DOCKED" ? "docked" : "orbit";

  return (
    <section className={`lcars-system__state lcars-system__state--${tone}`} aria-label="State">
      <div className="lcars-system__state-line">
        <p className="lcars-system__where">
          {statusWhere(status)} {shortSymbol(there, ship.nav.systemSymbol)}
        </p>
        <DockSwitch status={status} actions={actions} />
      </div>
      {transit && <TransitTimer nav={ship.nav} />}
      {status === "DOCKED" && (
        <div className="lcars-system__buttons">
          <PillButton
            accent="green"
            disabled={blocked !== null || noFuelTank}
            title={blocked ?? (noFuelTank ? "This ship has no fuel tank" : undefined)}
            onClick={() => { act({ kind: "refuel" }); }}
          >
            {refuelWords(ship, market, marketAnswered, hasMarket)}
          </PillButton>
        </div>
      )}
    </section>
  );
}
