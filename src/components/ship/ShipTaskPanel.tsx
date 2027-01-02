import { ShipAssign } from "../autopilot/ShipAssign";
import { useAutopilotStatusQuery, useShipTaskQuery } from "../../hooks/queries";
import { pauseWords } from "../fleet/pauseWords";
import { RoutineFull } from "../routine/RoutineFull";
import { useRoutineView } from "../routine/useRoutine";
import type { Ship } from "../../api/agentService";
import { kindOf, phaseOf, workKindLabel } from "../fleet/fleetView";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";

/** This ship's autopilot task (task, phase, target, deliver to), and in Shadow the proposal with "Assign" (meta#485). */
export function ShipTaskPanel({ ship }: { ship: Ship }) {
  const task = useShipTaskQuery(ship.symbol);
  const { data: snapshot } = useAutopilotStatusQuery();
  // The routine stands where the phase stood; without one to draw, the phase words stay (meta#629).
  const view = useRoutineView(task.data);
  return (
    <Panel title="Autopilot · this ship" accent="lavender" className="lcars-ship__task-panel">
      <QueryState query={task} notConfigured={view?.type === "note" ? view.text : "Autopilot has no task for this ship"} empty="Autopilot has not been asked yet">
        {(t) => (
          <dl className="lcars-ship__facts">
            <dt>Task</dt>
            <dd>{workKindLabel(kindOf(t))}</dd>
            {view === null && (
              <>
                <dt>Phase</dt>
                <dd>{phaseOf(t)}</dd>
              </>
            )}
            <dt>Target</dt>
            <dd>{t.asteroidWaypoint ?? "No target yet"}</dd>
            {t.taskKind === "contract" && (
              <>
                <dt>Deliver to</dt>
                <dd>{t.destinationWaypoint ?? "—"}</dd>
              </>
            )}
          </dl>
        )}
      </QueryState>
      {view?.type === "steps" && <RoutineFull view={view} ship={ship} pause={pauseWords(snapshot, view.task)} />}
      {view?.type === "note" && task.data && <p className="lcars-ship__routine-note">{view.text}</p>}
      <ShipAssign symbol={ship.symbol} carries={ship.cargo.units > 0} />
    </Panel>
  );
}
