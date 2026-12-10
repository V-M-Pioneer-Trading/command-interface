import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { waypointBaseSize } from "../../../map/sprites/registry";
import { isLabelVisible } from "../../../map/labelVisibility";
import { SHIP_FAMILY_SIZE, shipFamily } from "../../../map/sprites/ships";
import type { LayoutNode, ShipPosition } from "../../../map/systemLayout";
import type { Ship } from "../../../api/agentService";

const LABEL_FONT_PX = 10;
const LABEL_GAP_PX = 4;
// A ship's chip is sized from its symbol's length (the font is not measurable in an SVG without a DOM round trip).
const CHIP_CHAR_PX = 6;
const CHIP_PAD_PX = 5;
const CHIP_HEIGHT_PX = LABEL_FONT_PX + 6;

function shortName(symbol: string): string {
  return symbol.split("-").pop() ?? symbol;
}

/**
 * Drawn after every icon layer so labels always land on top, and at a
 * counter-scaled font size so text stays 10px on screen at any zoom.
 *
 * A ship carries a chip with its full symbol, the picked one brighter.
 * shortcut: chips are placed one per ship with no collision handling, so 100 ships in one place pile up; upgrade by
 * hiding chips below a zoom, as waypoint labels do, if a fleet that size appears.
 */
export function LabelLayer({
  nodes,
  ships,
  scale,
  hovered,
  selectedWaypoint,
  destination = null,
  selectedShip,
}: {
  nodes: LayoutNode[];
  ships: { ship: Ship; pos: ShipPosition }[];
  scale: number;
  hovered: string | null;
  selectedWaypoint: string | null;
  /** A course's destination keeps its label at any zoom, as the picked waypoint does. */
  destination?: string | null;
  selectedShip: string | null;
}) {
  const fontSize = screenToLocal(LABEL_FONT_PX, scale);
  const gap = screenToLocal(LABEL_GAP_PX, scale);
  const chipHeight = screenToLocal(CHIP_HEIGHT_PX, scale);

  return (
    <g className="lcars-map__labels" fontSize={fontSize}>
      {nodes
        .filter(
          (node) => node.symbol === destination || isLabelVisible(node, scale, { hovered, selected: selectedWaypoint }),
        )
        .map((node) => (
          <text
            key={node.symbol}
            className="lcars-map__waypoint-label"
            x={node.x}
            y={node.y + iconLocalSize(waypointBaseSize(node.type), scale) / 2 + gap + fontSize}
          >
            {shortName(node.symbol)}
          </text>
        ))}
      {ships.map(({ ship, pos }) => {
        const width = screenToLocal(ship.symbol.length * CHIP_CHAR_PX + CHIP_PAD_PX * 2, scale);
        const bottom = pos.y - iconLocalSize(SHIP_FAMILY_SIZE[shipFamily(ship.frame.symbol)], scale) / 2 - gap;
        return (
          <g key={ship.symbol} className={`lcars-map__ship-chip${ship.symbol === selectedShip ? " is-picked" : ""}`}>
            <rect x={pos.x - width / 2} y={bottom - chipHeight} width={width} height={chipHeight} rx={chipHeight / 2} />
            <text x={pos.x} y={bottom - chipHeight / 2} dominantBaseline="central">
              {ship.symbol}
            </text>
          </g>
        );
      })}
    </g>
  );
}
