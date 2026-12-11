import { useShipTaskQuery } from "../../hooks/queries";
import type { Ship } from "../../api/agentService";
import { kindOf, phaseOf, workKindLabel } from "../fleet/fleetView";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { ShipMiniMap } from "./ShipMiniMap";

/** The right column: this ship's autopilot task (read only) over a small map of its system. */
export function ShipRight({ ship }: { ship: Ship }) {
  const task = useShipTaskQuery(ship.symbol);

  return (
    <div className="lcars-ship__right">
      <Panel title="System" accent="blue" className="lcars-ship__map-panel">
        <ShipMiniMap ship={ship} />
      </Panel>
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
      </Panel>
    </div>
  );
}
