import { useState } from "react";
import type { Ship } from "../../api/agentService";
import { useKnownSystemsQuery } from "../../hooks/queries";
import { useCountdown } from "../../hooks/useCountdown";
import type { ShipActions } from "../../hooks/useShipActions";
import { PillButton } from "../common/PillButton";
import { JumpDialog, WarpDialog } from "./LeaveDialogs";
import { jumpDrawn, jumpTargets, leaveReason, warpDrawn, warpRange, warpTargets } from "./leaveSystem";

/**
 * "Jump…" and "Warp…" for one ship, the same on the map's ship panel and the Ship screen's Helm. Each is drawn only when
 * it can apply to this ship in principle and disabled with the reason when not now (`leaveSystem.ts`). The dialogs read
 * stored data only; opening one sends nothing, and the map follows nothing after the ship has left.
 */
export function LeaveButtons({ ship, actions }: { ship: Ship; actions: ShipActions }) {
  // Neither button applies: no read at all (the known-systems list is only worth reading for a ship that can leave).
  return jumpDrawn(ship) || warpDrawn(ship) ? <Drawn ship={ship} actions={actions} /> : null;
}

function Drawn({ ship, actions }: { ship: Ship; actions: ShipActions }) {
  const [open, setOpen] = useState<"jump" | "warp" | null>(null);
  const { data } = useKnownSystemsQuery();
  const systems = data?.data;
  const cooling = useCountdown(ship.cooldown.expiration) > 0;
  const { act, blocked } = actions;
  const jump = jumpDrawn(ship);
  const warp = warpDrawn(ship);

  const input = { ship, blocked, cooling, systems };
  const reasonOf = (kind: "jump" | "warp") => leaveReason(kind, input) ?? undefined;
  const close = () => { setOpen(null); };
  return (
    <>
      {jump && (
        <PillButton accent="violet" disabled={reasonOf("jump") !== undefined} title={reasonOf("jump")} onClick={() => { setOpen("jump"); }}>
          Jump…
        </PillButton>
      )}
      {warp && (
        <PillButton accent="violet" disabled={reasonOf("warp") !== undefined} title={reasonOf("warp")} onClick={() => { setOpen("warp"); }}>
          Warp…
        </PillButton>
      )}
      {open === "jump" && (
        <JumpDialog
          ship={ship}
          targets={jumpTargets(ship, systems)}
          blockedReason={blocked ?? undefined}
          onConfirm={(waypointSymbol) => { act({ kind: "jump", waypointSymbol }); }}
          onClose={close}
        />
      )}
      {open === "warp" && (
        <WarpDialog
          ship={ship}
          targets={warpTargets(ship, systems)}
          range={warpRange(ship)}
          blockedReason={blocked ?? undefined}
          onConfirm={(waypointSymbol) => { act({ kind: "warp", waypointSymbol }); }}
          onClose={close}
        />
      )}
    </>
  );
}
