import { Fragment } from "react";
import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { waypointBaseSize } from "../../../map/sprites/registry";
import { LABEL_FONT_PX, LABEL_GAP_PX, LABEL_LINE, labelText, markLines } from "../chipPlace";
import { isLabelVisible } from "../../../map/labelVisibility";
import type { LayoutNode } from "../../../map/systemLayout";

const SELLER_RING_GAP_PX = 4;
const SELLER_RING_WIDTH_PX = 2;

/**
 * The waypoint labels, drawn after every icon layer so they land on top, and at a counter-scaled font size so text
 * stays 10px on screen at any zoom. Only the ships' name chips are painted over them (`ShipChips`).
 */
export function LabelLayer({
  nodes,
  scale,
  hovered,
  selectedWaypoint,
  destination = null,
  marks,
  sellers,
}: {
  /** A ring and a line under the label for each market that sells the picked material (meta#590); shown at any zoom. */
  sellers?: ReadonlyMap<string, string> | undefined;
  /** A second line under the label, for a waypoint under construction. */
  marks?: ReadonlyMap<string, string>;
  nodes: LayoutNode[];
  scale: number;
  hovered: string | null;
  selectedWaypoint: string | null;
  /** A course's destination keeps its label at any zoom, as the picked waypoint does. */
  destination?: string | null;
}) {
  const fontSize = screenToLocal(LABEL_FONT_PX, scale);
  const gap = screenToLocal(LABEL_GAP_PX, scale);

  return (
    <g className="lcars-map__labels" fontSize={fontSize}>
      {nodes
        .filter(
          (node) =>
            node.symbol === destination || sellers?.has(node.symbol) === true || isLabelVisible(node, scale, { hovered, selected: selectedWaypoint }),
        )
        .map((node) => {
          const y = node.y + iconLocalSize(waypointBaseSize(node.type), scale) / 2 + gap + fontSize;
          const mark = marks?.get(node.symbol);
          const sells = sellers?.get(node.symbol);
          return (
            <Fragment key={node.symbol}>
              {sells !== undefined && (
                <>
                  <circle
                    className="lcars-map__seller-ring"
                    cx={node.x}
                    cy={node.y}
                    r={iconLocalSize(waypointBaseSize(node.type), scale) / 2 + screenToLocal(SELLER_RING_GAP_PX, scale)}
                    strokeWidth={screenToLocal(SELLER_RING_WIDTH_PX, scale)}
                  />
                  <text className="lcars-map__seller-label" x={node.x} y={y + (mark === undefined ? 1 : markLines(mark).length + 1) * fontSize * LABEL_LINE}>
                    {sells}
                  </text>
                </>
              )}
              <text className="lcars-map__waypoint-label" x={node.x} y={y}>
                {labelText(node.symbol)}
              </text>
              {mark !== undefined && (
                <text className="lcars-map__construction-label" y={y}>
                  {markLines(mark).map((line) => (
                    <tspan key={line} x={node.x} dy={fontSize * LABEL_LINE}>
                      {line}
                    </tspan>
                  ))}
                </text>
              )}
            </Fragment>
          );
        })}
    </g>
  );
}
