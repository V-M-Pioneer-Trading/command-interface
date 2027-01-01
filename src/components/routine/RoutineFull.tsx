import type { Ship } from "../../api/agentService";
import { routineHref } from "../../routing/route";
import { workKindLabel } from "../fleet/fleetView";
import { useNow } from "../../hooks/useNow";
import type { RoutineNode } from "./readRoutine";
import { loopWords, stepWords } from "./routineWords";
import { useProgress, useStepState, type RoutineSteps } from "./useRoutine";
import "./Routine.css";

const BADGES: Record<string, string> = { running: "Now", paused: "Paused", failing: "Failing", stopped: "Stopped" };

function cycleWords(beganAt: string | null, now: number): string {
  const began = beganAt === null ? NaN : Date.parse(beganAt);
  if (Number.isNaN(began)) return "—";
  const clock = new Date(began).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `began ${clock} · ${String(Math.max(0, Math.floor((now - began) / 60_000)))} min so far`;
}

/** The routine on the Ship screen (meta#629): every step, loops indented under their condition, the step of the phase lit. */
export function RoutineFull({ view, ship, pause }: { view: RoutineSteps; ship: Ship; pause: string | null }) {
  const { tone, stopped, failure, wait } = useStepState(view, ship, pause);
  const progress = useProgress(view, ship);
  const now = useNow();

  const list = (nodes: readonly RoutineNode[]) => (
    <ol className="lcars-routine__steps">
      {nodes.map((node) => {
        if ("step" in node) {
          const lit = node.step.name === view.current.name;
          return (
            <li
              key={node.step.name}
              data-step={node.step.name}
              className={`lcars-routine__step${lit ? ` is-current is-${tone}` : ""}`}
              {...(lit && { "aria-current": "step" as const })}
            >
              <span className="lcars-routine__number">{node.step.number}</span>
              <span className="lcars-routine__text">
                <span>{stepWords(node.step, view.current, view.task, ship)}</span>
                {lit && (failure ?? wait) !== null && <span className="lcars-routine__wait">{failure ?? wait}</span>}
              </span>
              {lit && <b className="lcars-routine__badge">{BADGES[tone]}</b>}
            </li>
          );
        }
        const first = node.nodes[0];
        const far = progress(node.condition);
        return (
          <li key={`loop ${first && "step" in first ? first.step.name : String(node.condition)}`} className="lcars-routine__loop">
            <p className="lcars-routine__until">
              <span aria-hidden="true">↻</span>
              <span className="lcars-routine__condition">{loopWords(node.condition)}</span>
              {far !== null && <b>{node.condition === "cargoFull" ? `hold ${far}` : far}</b>}
            </p>
            {list(node.nodes)}
          </li>
        );
      })}
    </ol>
  );

  return (
    <div className="lcars-routine" role="group" aria-label="Routine">
      {list(view.nodes)}
      <p className="lcars-routine__end">
        <span aria-hidden="true">■ </span>End of the cycle: back to the planner
      </p>
      {stopped && <p className="lcars-routine__note">Stopped: in Shadow nothing is sent until a cycle is confirmed again.</p>}
      {!stopped && pause !== null && (
        <p className="lcars-routine__note">
          {pause === "waiting"
            ? "The autopilot is paused. This ship waits where it is."
            : "The autopilot is paused. This ship finishes the action under way, then waits where it is."}
        </p>
      )}
      <p className="lcars-routine__cycle">
        <span>This cycle</span>
        <b>{cycleWords(view.task.cycleBeganAt, now)}</b>
      </p>
      <a className="lcars-routine__link" href={routineHref(view.task.taskKind)}>See the {workKindLabel(view.task.taskKind)} routine ›</a>
    </div>
  );
}
