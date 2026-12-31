import { Fragment } from "react";
import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { waypointBaseSize } from "../../../map/sprites/registry";
import { isLabelVisible } from "../../../map/labelVisibility";
import type { LayoutNode } from "../../../map/systemLayout";
import { shortSymbol, systemSymbolFromWaypoint } from "../../../utils/spaceTraders";

const LABEL_FONT_PX = 10;
const LABEL_GAP_PX = 4;

/**
 * The waypoint labels, drawn after the bodies and the crowds so they land on top of them, and at a counter-scaled font
 * size so text stays 10px on screen at any zoom. Only the ships come later: no label may cover a ship's chip. A chip is
 * not here: it is part of its ship (`ShipLayer`).
 */
export function LabelLayer({
  nodes,
  scale,
  hovered,
  selectedWaypoint,
  destination = null,
  marks,
}: {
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
          (node) => node.symbol === destination || isLabelVisible(node, scale, { hovered, selected: selectedWaypoint }),
        )
        .map((node) => {
          const y = node.y + iconLocalSize(waypointBaseSize(node.type), scale) / 2 + gap + fontSize;
          const mark = marks?.get(node.symbol);
          return (
            <Fragment key={node.symbol}>
              <text className="lcars-map__waypoint-label" x={node.x} y={y}>
                {shortSymbol(node.symbol, systemSymbolFromWaypoint(node.symbol) ?? "")}
              </text>
              {mark !== undefined && (
                <text className="lcars-map__construction-label" y={y}>
                  {/* "Under construction" over "40 %": on one line it is cut off at the edge of the fitted map. */}
                  {mark.split(" · ").map((line) => (
                    <tspan key={line} x={node.x} dy={fontSize * 1.15}>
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
