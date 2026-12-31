import type { Ship } from "../../api/agentService";
import { problemPlace, type OpenProblem } from "../autopilot/openProblems";
import { problemWords } from "../autopilot/anomalyWording";
import type { Detail } from "../../utils/eventLog";
import { SHIP_CONDITION_TYPE } from "../ship/shipCondition";

export interface ProblemCard {
  dedupeKey: string;
  /** The type in words ("Earnings stalled"). */
  title: string;
  /** One sentence from the detail, `null` when the type has none or the detail lacks what it needs. */
  sentence: string | null;
  /** The whole detail, shown on demand; `null` when it is empty. */
  detail: Detail | null;
  /** The ship and where it is, the waypoint, or "Whole fleet". */
  where: string;
  /** The oldest row's `detectedAt` (ISO), a floor: when the digest first shows this problem. */
  since: string;
  /** Set only when the detail names a ship (`detail.shipSymbol` is a string): the card picks it on the map. */
  shipSymbol: string | null;
  /** Set only when the detail names a market and no ship: the card picks that waypoint on the map. */
  waypointSymbol: string | null;
  /** Set only for a worn ship (meta#528): the ship whose Parts tool is the way to the fix. */
  repairShip?: string;
}

/** One card per open problem, in the order given (`groupProblems`: the newest first). No ship or waypoint is invented: see `problemPlace`. */
export function problemCards(problems: readonly OpenProblem[], ships: readonly Ship[]): ProblemCard[] {
  return problems.map((p) => {
    const place = problemPlace(p.detail, ships);
    return {
      dedupeKey: p.dedupeKey,
      ...problemWords(p.type, p.detail),
      ...place,
      since: p.firstDetectedAt,
      ...(p.type === SHIP_CONDITION_TYPE && place.shipSymbol !== null && { repairShip: place.shipSymbol }),
    };
  });
}
