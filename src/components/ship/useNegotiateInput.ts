import type { Ship } from "../../api/agentService";
import { useContractsQuery, useStoredSystemWaypointsQuery } from "../../hooks/queries";
import { NEGOTIATE_HOLD, usePressGuard } from "../../hooks/pressGuard";
import { useNow } from "../../hooks/useNow";
import type { NegotiateInput } from "./negotiate";

/**
 * What the Negotiate gate reads, for the button and for the Work tool, so two wirings of one gate cannot differ after a
 * failed refetch: the contracts copy and the stored waypoints of the ship's system (each only once answered: anything
 * else is "cannot tell"), the press hold and the clock. No token: a miss never reaches the game.
 */
export function useNegotiateInput(ship: Ship, blocked: string | null): NegotiateInput {
  const contracts = useContractsQuery();
  const waypoints = useStoredSystemWaypointsQuery(ship.nav.systemSymbol);
  const held = usePressGuard().has(NEGOTIATE_HOLD);
  const now = useNow();
  return {
    blocked,
    held,
    ship,
    // Boundary: the copy's answer is a list; anything else is "cannot tell".
    contracts: contracts.status === "success" && Array.isArray(contracts.data) ? contracts.data : undefined,
    waypoints: waypoints.status === "success" ? waypoints.data.data : undefined,
    now,
  };
}
