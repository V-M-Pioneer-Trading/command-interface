import { useState } from "react";
import { PillButton } from "../common/PillButton";
import type { Contract, Ship, ShipCargo } from "../../api/agentService";
import { contractGroups } from "../contracts/contractView";
import { useNow } from "../../hooks/useNow";

type RowMode = "sell" | "deliver" | "transfer" | "jettison";

/** Why Sell waits for the waypoint list: still loading says so, a failed read says it failed (never "Checking"). */
function unansweredReason(hasMarketplace: boolean | "pending" | "failed"): string | undefined {
  if (hasMarketplace === "pending") return "Checking whether this waypoint has a market";
  if (hasMarketplace === "failed") return "Could not check whether this waypoint has a market";
  return undefined;
}

export function CargoList({
  cargo,
  docked,
  hasMarketplace,
  currentWaypointSymbol,
  contracts,
  otherShipsAtWaypoint,
  onSell,
  onDeliver,
  onTransfer,
  onJettison,
  busy,
  blockedReason,
  inTransit = false,
}: {
  cargo: ShipCargo | null | undefined;
  docked: boolean;
  /** `"pending"` / `"failed"`: the waypoint list has not answered (still loading / the read failed), so "no market here" is not yet a fact. */
  hasMarketplace: boolean | "pending" | "failed";
  currentWaypointSymbol: string | undefined;
  contracts: Contract[] | undefined;
  otherShipsAtWaypoint: Ship[];
  onSell: (symbol: string, units: number) => void;
  onDeliver: (contractId: string, symbol: string, units: number) => void;
  onTransfer: (targetShipSymbol: string, symbol: string, units: number) => void;
  /** The goods are lost; one game call. */
  onJettison: (symbol: string, units: number) => void;
  busy: boolean;
  /** Why `busy` is on (no scope, signed out, another action running); it leads every disabled control's `title`. */
  blockedReason?: string | null;
  /** Under way: Transfer is not rendered. */
  inTransit?: boolean;
}) {
  const [activeRow, setActiveRow] = useState<{ symbol: string; mode: RowMode } | null>(null);
  const [units, setUnits] = useState(1);
  const [contractId, setContractId] = useState("");
  const [targetShip, setTargetShip] = useState("");

  const now = useNow();
  const inventory = cargo?.inventory ?? [];
  // The one rule for a running contract (accepted, not fulfilled, deadline not past), at the shared clock.
  const activeContracts = contractGroups(contracts ?? [], now).running;

  if (inventory.length === 0) {
    return <div className="lcars-cargo-list__empty">Cargo hold empty</div>;
  }

  const openRow = (symbol: string, mode: RowMode, rowUnits: number) => {
    setActiveRow(activeRow?.symbol === symbol && activeRow.mode === mode ? null : { symbol, mode });
    // Jettison starts at the whole stack (the goods are gone either way; the operator trims it); the others at 1.
    setUnits(mode === "jettison" ? rowUnits : 1);
    setContractId("");
    setTargetShip("");
  };

  const canSell = docked && hasMarketplace === true;
  const hasOtherShips = otherShipsAtWaypoint.length > 0;
  // The Ship section's rule: a control that cannot apply in the ship's state is not rendered (Sell and Deliver only
  // docked, Sell only at a market, Transfer not under way); one that is only forbidden renders disabled with a reason.
  const showSell = canSell || (docked && typeof hasMarketplace === "string");
  const showDeliver = docked;
  const showTransfer = !inTransit;

  return (
    <ul className="lcars-cargo-list">
      {inventory.map((item) => {
        const deliverableContracts = activeContracts.filter((c) =>
          (c.terms.deliver ?? []).some(
            (d) =>
              d.tradeSymbol === item.symbol &&
              d.destinationSymbol === currentWaypointSymbol &&
              d.unitsFulfilled < d.unitsRequired
          )
        );
        // A contract picked before it passed its deadline is no longer offered, so it no longer counts as picked.
        const contractPicked = deliverableContracts.some((c) => c.id === contractId);
        const canDeliver = docked && deliverableContracts.length > 0;

        return (
          <li key={item.symbol} className="lcars-cargo-list__row">
            <div className="lcars-cargo-list__main">
              <span className="lcars-cargo-list__symbol">{item.symbol}</span>
              <span className="lcars-cargo-list__units">{item.units}</span>
              {showSell && (
                <PillButton
                  accent="green"
                  disabled={!canSell || busy}
                  // Shown only docked and at a market, or while the waypoint list has not answered (still loading, or failed).
                  title={blockedReason ?? unansweredReason(hasMarketplace)}
                  onClick={() => { openRow(item.symbol, "sell", item.units); }}
                >
                  Sell
                </PillButton>
              )}
              {showDeliver && (
                <PillButton
                  accent="lavender"
                  disabled={!canDeliver || busy}
                  title={
                    blockedReason ?? (deliverableContracts.length === 0 ? "No contract needs this cargo delivered here" : undefined)
                  }
                  onClick={() => { openRow(item.symbol, "deliver", item.units); }}
                >
                  Deliver
                </PillButton>
              )}
              {showTransfer && (
                <PillButton
                  accent="blue"
                  disabled={!hasOtherShips || busy}
                  title={blockedReason ?? (!hasOtherShips ? "No other ship at this waypoint" : undefined)}
                  onClick={() => { openRow(item.symbol, "transfer", item.units); }}
                >
                  Transfer
                </PillButton>
              )}
              <PillButton
                accent="red"
                disabled={busy}
                title={blockedReason ?? "Throw this cargo into space"}
                onClick={() => { openRow(item.symbol, "jettison", item.units); }}
              >
                Jettison
              </PillButton>
            </div>
            {activeRow?.symbol === item.symbol && (
              <div className="lcars-cargo-list__expand">
                {activeRow.mode === "deliver" && (
                  <select value={contractId} onChange={(e) => { setContractId(e.target.value); }}>
                    <option value="">Select contract...</option>
                    {deliverableContracts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.id.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                )}
                {activeRow.mode === "transfer" && (
                  <select value={targetShip} onChange={(e) => { setTargetShip(e.target.value); }}>
                    <option value="">Select ship...</option>
                    {otherShipsAtWaypoint.map((s) => (
                      <option key={s.symbol} value={s.symbol}>
                        {s.symbol}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="number"
                  min={1}
                  max={item.units}
                  value={units}
                  onChange={(e) => { setUnits(Number(e.target.value)); }}
                />
                <PillButton
                  accent="orange"
                  disabled={
                    busy ||
                    units < 1 ||
                    units > item.units ||
                    (activeRow.mode === "deliver" && !contractPicked) ||
                    (activeRow.mode === "transfer" && !targetShip)
                  }
                  title={
                    blockedReason ??
                    (units < 1
                      ? "Enter at least 1 unit"
                      : units > item.units
                      ? `Only ${String(item.units)} in the hold`
                      : activeRow.mode === "deliver" && !contractPicked
                      ? "Select a contract"
                      : activeRow.mode === "transfer" && !targetShip
                      ? "Select a ship"
                      : undefined)
                  }
                  onClick={() => {
                    if (activeRow.mode === "sell") {
                      onSell(item.symbol, units);
                    } else if (activeRow.mode === "deliver") {
                      onDeliver(contractId, item.symbol, units);
                    } else if (activeRow.mode === "jettison") {
                      onJettison(item.symbol, units);
                    } else {
                      onTransfer(targetShip, item.symbol, units);
                    }
                    setActiveRow(null);
                  }}
                >
                  {activeRow.mode === "jettison" ? `Jettison ${String(units)} ${item.symbol} — lost for good` : "Confirm"}
                </PillButton>
                {activeRow.mode === "jettison" && (
                  <PillButton accent="tan" onClick={() => { setActiveRow(null); }}>
                    Cancel
                  </PillButton>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
