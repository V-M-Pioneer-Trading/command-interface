import { useState } from "react";
import type { Ship } from "../../api/agentService";
import { useShipPriceQuery, useShipTaskQuery } from "../../hooks/queries";
import { ConfirmDialog } from "./LeaveDialogs";

const PRICE_UNAVAILABLE = "Price unavailable";

/**
 * The Confirm of Repair… and Scrap… for one ship (meta#344). Mounted only while open, so opening it is the one price
 * read (a game read, once per open: `useShipPriceQuery`); Cancel and Escape send nothing. A failed read says "Price
 * unavailable" and Confirm stays possible: the game prices the call itself. Scrap names the ship, says it cannot be
 * undone, and warns when the autopilot has a task for it.
 */
export function ShipPriceDialog({
  kind,
  ship,
  blockedReason,
  onConfirm,
  onClose,
}: {
  kind: "repair" | "scrap";
  ship: Ship;
  /** Why the action is blocked now (the hand lock, scope, busy), or null. A blocked control never opens this, so the read is guarded too. */
  blockedReason: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  // Latched at mount: a block that lifts and returns must not re-send a failed read (one game read per open).
  const [readAllowed] = useState(blockedReason === null);
  const price = useShipPriceQuery(kind, ship.symbol, readAllowed);
  const task = useShipTaskQuery(ship.symbol);
  const scrap = kind === "scrap";
  const label = price.isError
    ? PRICE_UNAVAILABLE
    : price.data === undefined
      ? "Reading the price…"
      : price.data === null
        ? PRICE_UNAVAILABLE
        : `${scrap ? "Pays" : "Costs"} ${price.data.toLocaleString()} credits`;
  return (
    <ConfirmDialog
      title={`${scrap ? "Scrap" : "Repair"} ${ship.symbol}`}
      confirmLabel={scrap ? `Scrap ${ship.symbol}` : "Repair"}
      confirmReason={blockedReason ?? undefined}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p className="lcars-course-dialog__hint" role="status">{label}</p>
      {scrap && (
        <p className="lcars-course-dialog__hint">
          {ship.symbol} will be gone for good, with its cargo. This cannot be undone.
        </p>
      )}
      {scrap && task.status === "success" && task.data !== null && (
        <p className="lcars-course-dialog__hint">The autopilot has a task for {ship.symbol}; scrapping it leaves that task failing.</p>
      )}
    </ConfirmDialog>
  );
}
