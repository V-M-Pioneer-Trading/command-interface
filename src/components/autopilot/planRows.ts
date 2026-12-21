import type { Ship } from "../../api/agentService";
import { collator, kindOf, phaseOf, type TaskRead, type WorkKind } from "../fleet/fleetView";

export interface PlanRow {
  symbol: string;
  /** "unknown" for a task read that did not answer: never "none" (idle pool), which only a 404 says. */
  kind: WorkKind;
  /** Lower case words ("travel to asteroid"), `null` without a task. */
  phase: string | null;
  /** The field to mine or market to scout; `null` when the planner has not sent the ship anywhere yet (or there is no task). */
  target: string | null;
}

/** What each ship is on, for the Status tab's plan: one row per ship in numeric symbol order. */
export function planRows(ships: readonly Ship[], tasks: ReadonlyMap<string, TaskRead>): PlanRow[] {
  return ships
    .map((ship): PlanRow => {
      const read = tasks.get(ship.symbol);
      return {
        symbol: ship.symbol,
        kind: kindOf(read),
        phase: phaseOf(read),
        target: read?.asteroidWaypoint ?? null,
      };
    })
    .sort((a, b) => collator.compare(a.symbol, b.symbol));
}
