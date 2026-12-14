import { useMemo } from "react";
import { useCargoQuery, useShipsQuery } from "../../hooks/queries";
import { useShipActions, type ShipActions } from "../../hooks/useShipActions";
import { goBack, replaceRoute } from "../../routing/route";
import { nonEmpty } from "../../utils/nonEmpty";
import type { Ship } from "../../api/agentService";
import { JoinedButtons } from "../common/JoinedButtons";
import { StatusPill } from "../common/StatusPill";
import { TransitTimer } from "../shipDetail/TransitTimer";
import { Helm } from "./Helm";
import { ManualControlButton } from "./ManualControlButton";
import { PinMark } from "./PinMark";
import { ShipBay } from "./ShipBay";
import { ShipRight } from "./ShipRight";

const SWITCH = ["DOCKED", "IN_ORBIT"] as const;
const SWITCH_LABEL = { DOCKED: "Docked", IN_ORBIT: "Orbit" } as const;
/** Up to this many ships the strip shows them as a joined group (which never wraps; the strip wraps its other items); more are a select. */
const MAX_SWITCHER_BLOCKS = 6;

function Strip({ ship, ships, actions }: { ship: Ship; ships: readonly Ship[]; actions: ShipActions }) {
  const { data: cargo } = useCargoQuery(ship.symbol);
  const { act, blocked } = actions;
  const status = ship.nav.status;
  const switchValue = SWITCH.find((s) => s === status);

  return (
    <header className="lcars-ship__strip">
      <button type="button" className="lcars-ship__back" onClick={goBack}>‹ Back</button>
      {ships.length <= MAX_SWITCHER_BLOCKS ? (
        <JoinedButtons
          label="Switch ship"
          options={ships.map((s) => s.symbol)}
          value={ship.symbol}
          onChange={(symbol) => { replaceRoute({ kind: "ship", symbol }); }}
        />
      ) : (
        <select
          className="lcars-ship__switcher"
          aria-label="Switch ship"
          value={ship.symbol}
          onChange={(e) => { replaceRoute({ kind: "ship", symbol: e.target.value }); }}
        >
          {ships.map((s) => (
            <option key={s.symbol} value={s.symbol}>{s.symbol}</option>
          ))}
        </select>
      )}
      {status === "IN_TRANSIT" ? (
        <span className="lcars-ship__transit">
          <StatusPill status={status} />
          <TransitTimer nav={ship.nav} />
        </span>
      ) : (
        <JoinedButtons
          label="Docked or in orbit"
          accent="blue"
          options={SWITCH}
          value={switchValue}
          disabled={blocked !== null}
          title={blocked ?? undefined}
          labelOf={(s) => SWITCH_LABEL[s]}
          onChange={(next) => { act({ kind: next === "IN_ORBIT" ? "orbit" : "dock" }); }}
        />
      )}
      <ManualControlButton symbol={ship.symbol} />
      <PinMark symbol={ship.symbol} />
      <span className="lcars-ship__where">
        {ship.nav.waypointSymbol}
        {status === "IN_TRANSIT" ? " (destination)" : ""}
      </span>
      <span className="lcars-ship__gauge">FUEL {ship.fuel.current}/{ship.fuel.capacity}</span>
      <span className="lcars-ship__gauge">CARGO {cargo?.units ?? ship.cargo.units}/{cargo?.capacity ?? ship.cargo.capacity}</span>
      <h2 className="lcars-ship__title">
        {ship.symbol} · {nonEmpty(ship.frame.name) ?? ship.frame.symbol} · {nonEmpty(ship.registration.role) ?? "—"}
      </h2>
    </header>
  );
}

/** One ship, found: the top strip over Helm, the ship at its waypoint, and the autopilot column. Mount it with `key={symbol}`. */
export function ShipScreen({ ship }: { ship: Ship }) {
  const actions = useShipActions(ship.symbol);
  const { data: fleet } = useShipsQuery();
  const ships = useMemo(() => fleet ?? [ship], [fleet, ship]);

  return (
    <>
      <Strip ship={ship} ships={ships} actions={actions} />
      <div className="lcars-ship__columns">
        <Helm ship={ship} actions={actions} />
        <ShipBay ship={ship} ships={ships} actions={actions} />
        <ShipRight ship={ship} />
      </div>
    </>
  );
}
