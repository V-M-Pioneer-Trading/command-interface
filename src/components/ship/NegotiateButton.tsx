import type { Ship } from "../../api/agentService";
import { useContractsQuery, useStoredSystemWaypointsQuery } from "../../hooks/queries";
import { NEGOTIATE_HOLD, usePressGuard } from "../../hooks/pressGuard";
import type { ShipActions } from "../../hooks/useShipActions";
import { useNow } from "../../hooks/useNow";
import { PillButton } from "../common/PillButton";
import { negotiateReason } from "./negotiate";

/**
 * "Negotiate contract" for one ship, on the map's ship panel and the Ship screen's Work tool: one game call per press. Drawn for every ship;
 * disabled with the reason from stored data only (`negotiate.ts`). It reads the contracts copy and the stored waypoint
 * list (no token: a miss never reaches the game).
 */
export function NegotiateButton({ ship, actions }: { ship: Ship; actions: ShipActions }) {
  const contracts = useContractsQuery();
  const waypoints = useStoredSystemWaypointsQuery(ship.nav.systemSymbol);
  const held = usePressGuard().has(NEGOTIATE_HOLD);
  const now = useNow();
  const reason = negotiateReason({
    blocked: actions.blocked,
    held,
    ship,
    // Boundary: the copy's answer is a list; anything else is "cannot tell".
    contracts: contracts.status === "success" && Array.isArray(contracts.data) ? contracts.data : undefined,
    waypoints: waypoints.status === "success" ? waypoints.data.data : undefined,
    now,
  });
  return (
    <PillButton accent="lavender" disabled={reason !== undefined} title={reason} onClick={() => { actions.act({ kind: "negotiate" }); }}>
      {actions.pending === "negotiate" ? "Negotiating..." : "Negotiate contract"}
    </PillButton>
  );
}
