import type { Ship } from "../../api/agentService";
import type { Anomaly } from "../../api/automationService";
import { nonEmptyString, type Detail } from "../../utils/eventLog";
import { whereOf } from "../fleet/fleetView";

/** What a panel says when the digest answered 404: the anomaly scheduler is off here. */
export const ANOMALIES_NOT_CONFIGURED = "Anomaly detection isn't configured on this deployment (no webhook set).";

/** Open problems = distinct `dedupeKey` among the digest's anomalies (the digest has no open/closed flag). */
export function openProblemCount(anomalies: readonly { dedupeKey: string }[]): number {
  return new Set(anomalies.map((a) => a.dedupeKey)).size;
}

/** One open problem: every anomaly row with one `dedupeKey`, shown as the newest of them. */
export interface OpenProblem {
  dedupeKey: string;
  /** The newest row's type, detail and time. */
  type: string;
  detail: Anomaly["detail"];
  detectedAt: string;
  /** The oldest row's `detectedAt`: when the digest first shows this problem, a floor like `fired`, not when it began. */
  firstDetectedAt: string;
  /** How many rows carry this key. Counted inside the digest's own window and row cap (its 50 newest anomalies by default), so it is a floor, not a lifetime total. */
  fired: number;
  /** The newest row's delivery state: `null` = not delivered yet. */
  deliveredAt: string | null;
  deliveryAttempts: number;
}

/**
 * The digest's anomalies grouped one per `dedupeKey`, the problem with the newest row first. A group's state is its
 * newest row's (by `detectedAt`; the first listed wins a tie). Its length is `openProblemCount` of the same rows.
 */
export function groupProblems(anomalies: readonly Anomaly[]): OpenProblem[] {
  const groups = new Map<string, { newest: Anomaly; firstDetectedAt: string; fired: number }>();
  for (const a of anomalies) {
    const group = groups.get(a.dedupeKey);
    if (!group) groups.set(a.dedupeKey, { newest: a, firstDetectedAt: a.detectedAt, fired: 1 });
    else {
      group.fired += 1;
      if (Date.parse(a.detectedAt) > Date.parse(group.newest.detectedAt)) group.newest = a;
      if (Date.parse(a.detectedAt) < Date.parse(group.firstDetectedAt)) group.firstDetectedAt = a.detectedAt;
    }
  }
  return [...groups.values()]
    .map(({ newest, firstDetectedAt, fired }) => ({
      dedupeKey: newest.dedupeKey,
      type: newest.type,
      detail: newest.detail,
      detectedAt: newest.detectedAt,
      firstDetectedAt,
      fired,
      deliveredAt: newest.deliveredAt,
      deliveryAttempts: newest.deliveryAttempts,
    }))
    .sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt));
}

export const WHOLE_FLEET = "Whole fleet";

/**
 * Where a problem happened, from its detail alone: a string `shipSymbol` names a ship (with its place from the ships
 * read, or the symbol alone when the ship is not in that read), else a string `market` names a waypoint, else the problem
 * is about the whole fleet. `shipSymbol` is set only for a ship, `waypointSymbol` only for a market with no ship named:
 * the one thing a row picks on the map (the ship wins when the detail names both).
 */
export function problemPlace(
  detail: Detail,
  ships: readonly Ship[],
): { where: string; shipSymbol: string | null; waypointSymbol: string | null } {
  const shipSymbol = nonEmptyString(detail.shipSymbol);
  const market = nonEmptyString(detail.market);
  if (shipSymbol !== null) {
    const ship = ships.find((s) => s.symbol === shipSymbol);
    return { where: ship ? `${shipSymbol} · ${whereOf(ship)}` : shipSymbol, shipSymbol, waypointSymbol: null };
  }
  return { where: market ?? WHOLE_FLEET, shipSymbol, waypointSymbol: market };
}
