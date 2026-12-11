import type { LayoutNode } from "../../../map/systemLayout";
import { screenToLocal } from "../../../map/viewport";

export interface Transit {
  key: string;
  from: { x: number; y: number };
  to: LayoutNode;
}

/**
 * Dashed line for the part of a flight still to fly: from where the ship is drawn now to where it's going, so
 * nothing is left behind it. The start is the ship's placed position; the end comes from the layout index by
 * symbol, not from route.destination x/y — those carry a moon's *parent* coordinates, which would draw the path to
 * the wrong body once orbitals are fanned onto a ring.
 */
export function TransitPathLayer({ transits, scale }: { transits: Transit[]; scale: number }) {
  if (transits.length === 0) return null;
  const stroke = screenToLocal(1.5, scale);

  return (
    <g className="lcars-map__transit-paths">
      {transits.map(({ key, from, to }) => (
        <line
          key={key}
          className="lcars-map__transit-path"
          x1={from.x}
          y1={from.y}
          x2={to.x}
          y2={to.y}
          strokeWidth={stroke}
          strokeDasharray={`${String(screenToLocal(4, scale))} ${String(screenToLocal(3, scale))}`}
        />
      ))}
    </g>
  );
}
