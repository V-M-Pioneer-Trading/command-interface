import type { Ship } from "../../api/agentService";
import { whereOf } from "../fleet/fleetView";
import type { OpenProblem } from "../autopilot/openProblems";
import { anomalySentence, anomalyTitle } from "../autopilot/anomalyWording";

export interface ProblemCard {
  dedupeKey: string;
  type: string;
  /** The type in words ("Earnings stalled"). */
  title: string;
  /** One sentence from the detail, `null` when the type has none or the detail lacks what it needs. */
  sentence: string | null;
  /** The whole detail, shown on demand; `null` when it is empty. */
  detail: Record<string, unknown> | null;
  /** The ship and where it is, the waypoint, or "Whole fleet". */
  where: string;
  /** The oldest row's `detectedAt` (ISO), a floor: when the digest first shows this problem. */
  since: string;
  /** Set only when the detail names a ship (`detail.shipSymbol` is a string): the card links to it. */
  shipSymbol: string | null;
}

export const WHOLE_FLEET = "Whole fleet";

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/**
 * One card per open problem, in the order given (`groupProblems`: the newest first). Where it happened comes from the
 * detail alone: a string `shipSymbol` names a ship (with its place from the ships read, or the symbol alone when the
 * ship is not in that read), else a string `market` names a waypoint, else the problem is about the whole fleet. No
 * link is invented: only a string `shipSymbol` makes one.
 */
export function problemCards(problems: readonly OpenProblem[], ships: readonly Ship[]): ProblemCard[] {
  const shipOf = new Map(ships.map((ship) => [ship.symbol, ship]));
  return problems.map((p) => {
    const shipSymbol = text(p.detail.shipSymbol);
    const market = text(p.detail.market);
    const ship = shipSymbol === null ? undefined : shipOf.get(shipSymbol);
    let where = WHOLE_FLEET;
    if (shipSymbol !== null) where = ship ? `${shipSymbol} · ${whereOf(ship)}` : shipSymbol;
    else if (market !== null) where = market;
    return {
      dedupeKey: p.dedupeKey,
      type: p.type,
      title: anomalyTitle(p.type),
      sentence: anomalySentence(p.type, p.detail),
      detail: Object.keys(p.detail).length === 0 ? null : p.detail,
      where,
      since: p.firstDetectedAt,
      shipSymbol,
    };
  });
}
