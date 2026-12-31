import { ShipAssign } from "../autopilot/ShipAssign";
import { useShipTaskQuery } from "../../hooks/queries";
import type { Ship } from "../../api/agentService";
import { kindOf, phaseOf, workKindLabel } from "../fleet/fleetView";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";

/** This ship's autopilot task (task, phase, target, deliver to), and in Shadow the proposal with "Assign" (meta#485). */
export function ShipTaskPanel({ ship }: { ship: Ship }) {
  const task = useShipTaskQuery(ship.symbol);
  return (
    <Panel title="Autopilot · this ship" accent="lavender" className="lcars-ship__task-panel">
      <QueryState query={task} notConfigured="Autopilot has no task for this ship" empty="Autopilot has not been asked yet">
        {(t) => (
          <dl className="lcars-ship__facts">
            <dt>Task</dt>
            <dd>{workKindLabel(kindOf(t))}</dd>
            <dt>Phase</dt>
            <dd>{phaseOf(t)}</dd>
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
      <ShipAssign symbol={ship.symbol} carries={ship.cargo.units > 0} />
    </Panel>
  );
}
