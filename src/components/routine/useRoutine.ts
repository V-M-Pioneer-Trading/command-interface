import type { Ship } from "../../api/agentService";
import { useContractsQuery, useRoutinesQuery, type TaskRead } from "../../hooks/queries";
import { useCountdown } from "../../hooks/useCountdown";
import { failureCountOf } from "../fleet/fleetView";
import { routineView, type RoutineView } from "./routineView";

/** What stands where this ship's phase stood, or null for today's words. */
export const useRoutineView = (read: TaskRead): RoutineView | null => routineView(useRoutinesQuery().data, read);

export type RoutineSteps = Extract<RoutineView, { type: "steps" }>;

const inWords = (seconds: number) => (seconds >= 60 ? `${String(Math.ceil(seconds / 60))} min` : `${String(Math.ceil(seconds))} s`);

/**
 * How the step stands, from reads the screen already makes: stopped (a Shadow cycle that was interrupted), failing,
 * paused or running, and what it waits for (an arrival, a cooldown).
 */
export function useStepState({ task, current }: RoutineSteps, ship: Ship, pause: string | null) {
  const arrives = useCountdown(ship.nav.status === "IN_TRANSIT" ? ship.nav.route.arrival : null);
  const cools = useCountdown(current.action === "goTo" ? null : ship.cooldown.expiration);
  const stopped = task.confirmedCycle === "interrupted";
  const count = failureCountOf(task);
  const why = task.failureCount > 0 ? "the action was refused or went wrong" : "a service could not be reached or turned us away";
  const failure = count > 0 ? `Failed ${String(count)}× in a row: ${why}` : null;
  let wait: string | null = null;
  if (!stopped && pause !== "waiting") {
    if (arrives > 0) wait = `arrives in ${inWords(arrives)}`;
    else if (cools > 0) wait = `cooling down ${inWords(cools)}`;
  }
  const tone = stopped ? "stopped" : failure !== null ? "failing" : pause !== null ? "paused" : "running";
  return { tone, stopped, failure, wait };
}

/**
 * How far a loop is, where a stored number says so: the hold, or the delivered units. The units required are the
 * contracts read's, used only where a screen already made it: nothing is asked for here.
 */
export function useProgress({ task }: RoutineSteps, ship: Ship): (condition: string | null) => string | null {
  const { data } = useContractsQuery({ enabled: false });
  const required = data
    ?.find((c) => c.id === task.contractId)
    ?.terms.deliver?.find((d) => d.tradeSymbol === task.tradeSymbol && d.destinationSymbol === task.destinationWaypoint)?.unitsRequired;
  return (condition) => {
    if (condition === "cargoFull") return `${String(ship.cargo.units)} of ${String(ship.cargo.capacity)}`;
    if (condition !== "contractDelivered") return null;
    return required === undefined ? `${String(task.unitsDelivered)} delivered` : `${String(task.unitsDelivered)} of ${String(required)} units`;
  };
}
