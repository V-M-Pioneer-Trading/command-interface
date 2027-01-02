import type { Ship } from "../../api/agentService";
import type { AutopilotSnapshot } from "../../api/automationService";
import { useAutopilotStatusQuery, useContractsQuery, useRoutinesQuery, type TaskRead } from "../../hooks/queries";
import { useCountdown } from "../../hooks/useCountdown";
import { failureCountOf } from "../fleet/fleetView";
import { routineView, type RoutineView } from "./routineView";

/** What stands where this ship's phase stood, or null for today's words. */
export const useRoutineView = (read: TaskRead): RoutineView | null => routineView(useRoutinesQuery().data, read);

export type RoutineSteps = Extract<RoutineView, { type: "steps" }>;

const inWords = (seconds: number) => (seconds >= 60 ? `${String(Math.ceil(seconds / 60))} min` : `${String(Math.ceil(seconds))} s`);

/** Why an interrupted task is sent nothing: the service says "interrupted" in any mode but Live, so the words follow the status read. */
function stoppedWords(snapshot: AutopilotSnapshot | undefined): string {
  if (snapshot?.mode === "shadow") return "in Shadow nothing is sent until a cycle is confirmed again";
  if (snapshot?.status === "aborted") return "the autopilot is aborted and nothing is sent; arming Live resumes it";
  return "nothing is sent for it now";
}

/**
 * How the step stands, from reads the screen already makes: stopped (an interrupted cycle, with why), failing,
 * paused or running, and what it waits for (an arrival, a cooldown).
 */
export function useStepState({ task, current }: RoutineSteps, ship: Ship, pause: string | null) {
  const arrives = useCountdown(ship.nav.status === "IN_TRANSIT" ? ship.nav.route.arrival : null);
  const cools = useCountdown(current.action === "goTo" ? null : ship.cooldown.expiration);
  const { data: snapshot } = useAutopilotStatusQuery();
  const stopped = task.confirmedCycle === "interrupted" ? stoppedWords(snapshot) : null;
  const count = failureCountOf(task);
  const why = [
    task.failureCount > 0 ? "the action was refused or went wrong" : null,
    task.unrelatedFailureCount > 0 ? "a service could not be reached or turned us away" : null,
  ].filter((w) => w !== null).join(", and ");
  const failure = count > 0 ? `Failed ${String(count)}× in a row: ${why}` : null;
  let wait: string | null = null;
  if (stopped === null && pause !== "waiting") {
    if (arrives > 0) wait = `arrives in ${inWords(arrives)}`;
    else if (cools > 0) wait = `cooling down ${inWords(cools)}`;
  }
  const tone = stopped !== null ? "stopped" : failure !== null ? "failing" : pause !== null ? "paused" : "running";
  return { tone, stopped, failure, wait };
}

/**
 * How far a loop is, where a stored number says so: the hold, or the delivered units. The contract's own numbers are
 * used where a screen already read the contracts (nothing is asked for here); the task counts only its own deliveries.
 */
export function useProgress({ task }: RoutineSteps, ship: Ship): (condition: string | null) => string | null {
  const { data } = useContractsQuery({ enabled: false });
  const delivery = data
    ?.find((c) => c.id === task.contractId)
    ?.terms.deliver?.find((d) => d.tradeSymbol === task.tradeSymbol && d.destinationSymbol === task.destinationWaypoint);
  return (condition) => {
    if (condition === "cargoFull") return `${String(ship.cargo.units)} of ${String(ship.cargo.capacity)}`;
    if (condition !== "contractDelivered") return null;
    if (delivery === undefined) return `${String(task.unitsDelivered)} delivered`;
    return `${String(Math.max(delivery.unitsFulfilled, task.unitsDelivered))} of ${String(delivery.unitsRequired)} units`;
  };
}
