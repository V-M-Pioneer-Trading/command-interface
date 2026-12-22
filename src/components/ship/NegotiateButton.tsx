import type { Ship } from "../../api/agentService";
import type { ShipActions } from "../../hooks/useShipActions";
import { PillButton } from "../common/PillButton";
import { negotiateReason } from "./negotiate";
import { useNegotiateInput } from "./useNegotiateInput";

/**
 * "Negotiate contract" for one ship, on the map's ship panel and the Ship screen's Work tool: one game call per press. Drawn for every ship;
 * disabled with the reason from stored data only (`negotiate.ts`). It reads the contracts copy and the stored waypoint
 * list (no token: a miss never reaches the game).
 */
export function NegotiateButton({ ship, actions }: { ship: Ship; actions: ShipActions }) {
  const reason = negotiateReason(useNegotiateInput(ship, actions.blocked));
  return (
    <PillButton accent="lavender" disabled={reason !== undefined} title={reason} onClick={() => { actions.act({ kind: "negotiate" }); }}>
      {actions.pending === "negotiate" ? "Negotiating..." : "Negotiate contract"}
    </PillButton>
  );
}
