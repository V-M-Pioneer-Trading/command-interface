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

const BUTTONS: { kind: Exclude<HandKind, "refine">; label: string; accent: Accent; group: "work" | "parts" }[] = [
  { kind: "siphon", label: "Siphon", accent: "violet", group: "work" },
  { kind: "scanSystems", label: "Scan systems", accent: "blue", group: "work" },
  { kind: "scanWaypoints", label: "Scan waypoints", accent: "blue", group: "work" },
  { kind: "scanShips", label: "Scan ships", accent: "blue", group: "work" },
  { kind: "chart", label: "Chart", accent: "green", group: "work" },
  { kind: "repair", label: "Repair…", accent: "orange", group: "parts" },
  { kind: "scrap", label: "Scrap…", accent: "red", group: "parts" },
];

/**
 * The hand controls (meta#344), split by tool (meta#396): the Work tool's row has siphon, the three scans and chart, then the cooldown; the Parts tool's row has repair and scrap. Each is drawn
 * only when the mount is fitted (`handDrawn`) and disabled with the reason from stored data (`handReason`). `here` is the
 * stored row of the ship's waypoint from the read the Ship screen already makes; this row adds no read of its own.
 */
export function ShipControls({ ship, actions, here, group }: { ship: Ship; actions: ShipActions; here: Waypoint | undefined; group: "work" | "parts" }) {
  const [open, setOpen] = useState<"repair" | "scrap" | null>(null);
  const cooling = useCountdown(ship.cooldown.expiration) > 0;
  const { act, blocked } = actions;
  const reasonOf = (kind: HandKind) => handReason(kind, { blocked, ship, cooling, here });
  return (
    <div className="lcars-ship__actions">
      <span className="lcars-ship__label">{group === "work" ? "Ship controls" : "Repair and scrap"}</span>
      {BUTTONS.filter((b) => b.group === group && handDrawn(b.kind, ship)).map((b) => (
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
      {group === "work" && <CooldownTimer cooldown={ship.cooldown} />}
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
