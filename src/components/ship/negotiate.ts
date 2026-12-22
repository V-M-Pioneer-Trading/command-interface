import type { Contract, Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { blockedCondition, firstUnmet, type Condition } from "./conditions";
import { contractGroups } from "../contracts/contractView";

export const IN_TRANSIT_REASON = "Ship is in transit: it must be at a waypoint";
export const ONE_CONTRACT_REASON = "A contract is already ongoing or offered (the game allows 1)";
export const NO_FACTION_REASON = "No faction is present at this waypoint";
export const NEGOTIATE_HELD_REASON = "A contract was just negotiated; waiting for the list to refresh";

/** The game allows one contract at a time (ongoing or offered). Fixed. */
const MAX_OPEN_CONTRACTS = 1;

/** The `faction` member the game puts on a waypoint; the generated type does not declare it. */
export const hasFaction = (w: Waypoint): boolean => "faction" in w && typeof w.faction === "object" && w.faction !== null;

export interface NegotiateInput {
  blocked: string | null;
  held: boolean;
  ship: Ship;
  /** The contracts copy as answered, else undefined. */
  contracts: readonly Contract[] | undefined;
  /** The stored waypoint list of the ship's system as answered, else undefined. */
  waypoints: readonly Waypoint[] | undefined;
  now: number;
}

/**
 * The conditions of Negotiate in the order its gate checks them, stored data only: anything not answered, not found or
 * uncharted is "cannot tell", which counts as met (the game answers, its error shows).
 */
export function negotiateConditions(input: NegotiateInput): Condition[] {
  const { blocked, held, ship, contracts, waypoints, now } = input;
  const g = contracts === undefined ? undefined : contractGroups(contracts, now);
  const here = waypoints?.find((w) => w.symbol === ship.nav.waypointSymbol);
  return [
    ...blockedCondition(blocked),
    { reason: NEGOTIATE_HELD_REASON, label: "No negotiation just made", met: !held },
    { reason: IN_TRANSIT_REASON, label: "Not under way", met: ship.nav.status !== "IN_TRANSIT" },
    { reason: ONE_CONTRACT_REASON, label: "No contract ongoing or offered", met: g === undefined || g.running.length + g.offered.length < MAX_OPEN_CONTRACTS },
    { reason: NO_FACTION_REASON, label: "A faction is present here", met: here === undefined || here.traits.some((t) => t.symbol === "UNCHARTED") || hasFaction(here), fix: "course" },
  ];
}

/** Why Negotiate is disabled, or undefined: the first unmet condition of `negotiateConditions`. */
export function negotiateReason(input: NegotiateInput): string | undefined {
  return firstUnmet(negotiateConditions(input));
}
