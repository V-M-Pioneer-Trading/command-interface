import type { Ship } from "../../api/agentService";
import { problemPlace, type OpenProblem } from "../autopilot/openProblems";
import { problemWords } from "../autopilot/anomalyWording";
import type { Detail } from "../../utils/eventLog";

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
}

/** One card per open problem, in the order given (`groupProblems`: the newest first). No ship or waypoint is invented: see `problemPlace`. */
export function problemCards(problems: readonly OpenProblem[], ships: readonly Ship[]): ProblemCard[] {
  return problems.map((p) => ({
    dedupeKey: p.dedupeKey,
    ...problemWords(p.type, p.detail),
    ...problemPlace(p.detail, ships),
    since: p.firstDetectedAt,
  }));
}
