import type { Contract, Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { contractGroups } from "../contracts/contractView";

export const IN_TRANSIT_REASON = "Ship is in transit: it must be at a waypoint";
export const ONE_CONTRACT_REASON = "A contract is already ongoing or offered (the game allows 1)";
export const NO_FACTION_REASON = "No faction is present at this waypoint";
export const NEGOTIATE_HELD_REASON = "A contract was just negotiated; waiting for the list to refresh";

/** The game allows one contract at a time (ongoing or offered). Fixed. */
const MAX_OPEN_CONTRACTS = 1;

/** The `faction` member the game puts on a waypoint; the generated type does not declare it. */
const hasFaction = (w: Waypoint): boolean => "faction" in w && typeof w.faction === "object" && w.faction !== null;

/**
 * Why Negotiate is disabled, or undefined. First match wins, stored data only: anything not answered, not found or
 * uncharted is "cannot tell" and leaves the button enabled (the game answers, its error shows).
 */
export function negotiateReason(input: {
  blocked: string | null;
  held: boolean;
  ship: Ship;
  /** The contracts copy as answered, else undefined. */
  contracts: readonly Contract[] | undefined;
  /** The stored waypoint list of the ship's system as answered, else undefined. */
  waypoints: readonly Waypoint[] | undefined;
  now: number;
}): string | undefined {
  const { blocked, held, ship, contracts, waypoints, now } = input;
  if (blocked !== null) return blocked;
  if (held) return NEGOTIATE_HELD_REASON;
  if (ship.nav.status === "IN_TRANSIT") return IN_TRANSIT_REASON;
  if (contracts !== undefined) {
    const g = contractGroups(contracts, now);
    if (g.running.length + g.offered.length >= MAX_OPEN_CONTRACTS) return ONE_CONTRACT_REASON;
  }
  const here = waypoints?.find((w) => w.symbol === ship.nav.waypointSymbol);
  if (here !== undefined && !here.traits.some((t) => t.symbol === "UNCHARTED") && !hasFaction(here)) return NO_FACTION_REASON;
  return undefined;
}
