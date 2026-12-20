import { useState } from "react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { useCountdown } from "../../hooks/useCountdown";
import type { ShipActions } from "../../hooks/useShipActions";
import type { Accent } from "../common/accent";
import { PillButton } from "../common/PillButton";
import { CooldownTimer } from "../shipDetail/CooldownTimer";
import { handDrawn, handReason, type HandKind } from "./handActions";
import { ShipPriceDialog } from "./ShipPriceDialog";

const BUTTONS: { kind: Exclude<HandKind, "refine">; label: string; accent: Accent }[] = [
  { kind: "siphon", label: "Siphon", accent: "violet" },
  { kind: "scanSystems", label: "Scan systems", accent: "blue" },
  { kind: "scanWaypoints", label: "Scan waypoints", accent: "blue" },
  { kind: "scanShips", label: "Scan ships", accent: "blue" },
  { kind: "chart", label: "Chart", accent: "green" },
  { kind: "repair", label: "Repair…", accent: "orange" },
  { kind: "scrap", label: "Scrap…", accent: "red" },
];

/**
 * The "Ship controls" row (meta#344): siphon, the three scans, chart, repair and scrap, then the cooldown. Each is drawn
 * only when the mount is fitted (`handDrawn`) and disabled with the reason from stored data (`handReason`). `here` is the
 * stored row of the ship's waypoint from the read the Ship screen already makes; this row adds no read of its own.
 */
export function ShipControls({ ship, actions, here }: { ship: Ship; actions: ShipActions; here: Waypoint | undefined }) {
  const [open, setOpen] = useState<"repair" | "scrap" | null>(null);
  const cooling = useCountdown(ship.cooldown.expiration) > 0;
  const { act, blocked } = actions;
  const reasonOf = (kind: HandKind) => handReason(kind, { blocked, ship, cooling, here });
  return (
    <div className="lcars-ship__actions">
      <span className="lcars-ship__label">Ship controls</span>
      {BUTTONS.filter((b) => handDrawn(b.kind, ship)).map((b) => (
        <PillButton
          key={b.kind}
          accent={b.accent}
          disabled={reasonOf(b.kind) !== undefined}
          title={reasonOf(b.kind)}
          onClick={() => {
            if (b.kind === "repair" || b.kind === "scrap") setOpen(b.kind);
            else act({ kind: b.kind });
          }}
        >
          {b.label}
        </PillButton>
      ))}
      <CooldownTimer cooldown={ship.cooldown} />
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
