import type { LayoutNode, ShipPosition } from "../../../map/systemLayout";
import { screenToLocal } from "../../../map/viewport";

/**
 * The course drawn for a ship that is picked: a dashed blue line from where the ship is drawn to the destination's
 * place on the map. The end comes from the layout index by symbol (a moon's course ends on its ring), never from
 * the waypoint's raw x/y, which is its parent's.
 */
export function CourseLayer({ from, to, scale }: { from: ShipPosition; to: LayoutNode; scale: number }) {
  return (
    <g className="lcars-map__course-layer">
      <line
        className="lcars-map__course"
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
        strokeWidth={screenToLocal(2, scale)}
        strokeDasharray={`${String(screenToLocal(6, scale))} ${String(screenToLocal(4, scale))}`}
      />
    </g>
  );
}
