import { Fragment } from "react";
import type { Ship } from "../../api/agentService";
import { stepsOf, type RoutineNode } from "./readRoutine";
import { conditionWords, nowWords, shortWords } from "./routineWords";
import { useProgress, useStepState, type RoutineSteps } from "./useRoutine";
import "./Routine.css";

/** The innermost loop round the current step that a stored number measures, as [condition, how far]. */
function measured(
  nodes: readonly RoutineNode[],
  current: string,
  progress: (condition: string | null) => string | null,
): [string, string] | null {
  for (const node of nodes) {
    if ("step" in node || !stepsOf(node.nodes).some((s) => s.name === current)) continue;
    const inner = measured(node.nodes, current, progress);
    if (inner) return inner;
    const far = progress(node.condition);
    return node.condition !== null && far !== null ? [node.condition, far] : null;
  }
  return null;
}

/** The routine on a ship card (meta#629): short words, a loop in a frame, the current step lit, and what it is doing now. */
export function RoutineLine({ view, ship, pause }: { view: RoutineSteps; ship: Ship; pause: string | null }) {
  const { tone, stopped, failure, wait } = useStepState(view, ship, pause);
  const progress = useProgress(view, ship);
  const far = measured(view.nodes, view.current.name, progress);

  const row = (nodes: readonly RoutineNode[], between: boolean) =>
    nodes.map((node, i) => (
      <Fragment key={"step" in node ? node.step.name : `loop ${String(i)}`}>
        {between && i > 0 && <span className="lcars-routine__then" aria-hidden="true">▸</span>}
        {"step" in node ? (
          <span
            className={`lcars-routine__chip${node.step.name === view.current.name ? ` is-current is-${tone}` : ""}`}
            {...(node.step.name === view.current.name && { "aria-current": "step" as const })}
          >
            {shortWords(node.step)}
          </span>
        ) : (
          <span className="lcars-routine__frame" data-loop title={node.condition === null ? "Repeat" : `Repeat until ${conditionWords(node.condition)}`}>
            <span aria-hidden="true">↻</span>
            {row(node.nodes, false)}
          </span>
        )}
      </Fragment>
    ));

  const doing = [nowWords(view.current, view.task, ship), stopped ? "nothing is sent until a cycle is confirmed again" : pause, failure, wait].filter(
    (part) => part !== null,
  );

  return (
    <div className="lcars-routine lcars-routine--line">
      <div className="lcars-routine__chips" role="group" aria-label="Routine">
        {row(view.nodes, true)}
      </div>
      <p className={`lcars-routine__now is-${tone}`}>
        <span>{stopped ? "Stopped at" : "Now"}: </span>
        <b>{doing.join(" · ")}</b>
      </p>
      {far !== null && (
        <p className="lcars-routine__now">
          <span>Until {conditionWords(far[0])}</span>
          <b>{far[1]}</b>
        </p>
      )}
    </div>
  );
}
