import { useState } from "react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { useCountdown } from "../../hooks/useCountdown";
import type { ShipActions } from "../../hooks/useShipActions";
import type { Accent } from "../common/accent";
import { PillButton } from "../common/PillButton";
import { handReason, type HandKind } from "./handActions";
import { ShipPriceDialog } from "./ShipPriceDialog";

const BUTTONS: { kind: "repair" | "scrap"; label: string; accent: Accent }[] = [
  { kind: "repair", label: "Repair…", accent: "orange" },
  { kind: "scrap", label: "Scrap…", accent: "red" },
];

/**
 * Repair… and Scrap…, the Parts tool's hand controls (meta#344, meta#396; the others are the Work tool's jobs, meta#398), disabled with the reason from stored data (`handReason`). `here` is the
 * stored row of the ship's waypoint from the read the Ship screen already makes; this row adds no read of its own.
 */
export function ShipControls({ ship, actions, here }: { ship: Ship; actions: ShipActions; here: Waypoint | undefined }) {
  const [open, setOpen] = useState<"repair" | "scrap" | null>(null);
  const cooling = useCountdown(ship.cooldown.expiration) > 0;
  const { act, blocked } = actions;
  const reasonOf = (kind: HandKind) => handReason(kind, { blocked, ship, cooling, here });
  return (
    <div className="lcars-ship__actions">
      <span className="lcars-ship__label">Repair and scrap</span>
      {BUTTONS.map((b) => (
        <PillButton
          key={b.kind}
          accent={b.accent}
          disabled={reasonOf(b.kind) !== undefined}
          title={reasonOf(b.kind)}
          onClick={() => {
            setOpen(b.kind);
          }}
        >
          {b.label}
        </PillButton>
      ))}
      {open !== null && (
        <ShipPriceDialog
          kind={open}
          ship={ship}
          blockedReason={blocked}
          onConfirm={() => { act({ kind: open }); }}
          onClose={() => { setOpen(null); }}
        />
      )}
    </div>
  );
}
