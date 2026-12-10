import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { waypointBaseSize, waypointSpriteId } from "../../../map/sprites/registry";
import { traitBadgeId } from "../../../map/sprites/ships";
import type { LayoutNode } from "../../../map/systemLayout";
import type { Waypoint } from "../../../api/navigationService";
import type { BadgeTip } from "../badgeTip";
import { FocusRing, SelectionRing } from "./SelectionRing";
import { pressKeys } from "./pressKeys";

const BADGE_SCREEN_SIZE = 7;
const BADGE_MIN_SCALE = 2;

/**
 * Padding around an icon's edge that also responds to hover/click, in screen px.
 *
 * Capped per node by `clearance` — the room it has before reaching another
 * body's drawn icon. A flat inflation is what used to make small waypoints
 * overhang whatever they sat beside and eat 4-19% of nearby planets. This way a
 * body with space around it gets the full margin, and one in a tight cluster
 * falls back to its own icon.
 */
const HIT_PAD_SCREEN = 5;

/** Trait/status badges, corner-mounted, only once there's room to read them. */
function badgesFor(waypoint: Waypoint) {
  const traits = waypoint.traits.map((t) => t.symbol);
  const out: { id: string | null; corner: [number, number] }[] = [];
  if (traits.includes("MARKETPLACE")) out.push({ id: traitBadgeId("MARKETPLACE"), corner: [-1, 1] });
  if (traits.includes("SHIPYARD")) out.push({ id: traitBadgeId("SHIPYARD"), corner: [1, 1] });
  if (waypoint.isUnderConstruction) {
    out.push({ id: traitBadgeId("UNDER_CONSTRUCTION"), corner: [1, -1] });
  }
  return out.filter((b): b is { id: string; corner: [number, number] } => b.id !== null);
}

/**
 * With `onSelect`, every waypoint is a button: Tab reaches it, Enter and Space press it like a click, and its
 * `aria-label` is "<symbol> · <type>". Without it (a read-only map) a waypoint is plain drawing: no role, no tab stop.
 * shortcut: Tab can land on a waypoint that is panned off-screen; upgrade by scrolling it into view on focus.
 */
export function WaypointLayer({
  nodes,
  scale,
  selectedSymbol,
  destinationSymbol = null,
  onSelect,
  onHover,
  onBadgeHover,
}: {
  nodes: LayoutNode<Waypoint>[];
  scale: number;
  selectedSymbol: string | null;
  /** The waypoint a drawn course ends at: a blue ring. */
  destinationSymbol?: string | null;
  onSelect?: (node: LayoutNode<Waypoint>) => void;
  onHover?: (symbol: string | null) => void;
  onBadgeHover?: (tip: BadgeTip | null) => void;
}) {
  const showBadges = scale >= BADGE_MIN_SCALE;
  const badgeSize = screenToLocal(BADGE_SCREEN_SIZE, scale);

  return (
    <g className="lcars-map__waypoints">
      {nodes.map((node) => {
        const size = iconLocalSize(waypointBaseSize(node.type), scale);
        const half = size / 2;
        // Circular rather than a square: a square's corners reach 1.41x its
        // half-width, which is exactly where a neighbour tends to be.
        const budget = node.clearance;
        const hitRadius = Math.max(half, Math.min(half + screenToLocal(HIT_PAD_SCREEN, scale), budget));
        const isSelected = node.symbol === selectedSymbol;
        const press = onSelect ? () => { onSelect(node); } : undefined;

        return (
          <g
            key={node.symbol}
            className={`lcars-map__waypoint${onSelect ? "" : " is-static"}`}
            transform={`translate(${String(node.x)}, ${String(node.y)})`}
            {...(press && {
              role: "button",
              tabIndex: 0,
              "aria-label": `${node.symbol} · ${node.type}`,
              "aria-pressed": isSelected,
              onClick: (e: { stopPropagation: () => void }) => {
                e.stopPropagation();
                press();
              },
              onKeyDown: pressKeys(press),
            })}
            onPointerEnter={() => { onHover?.(node.symbol); }}
            onPointerLeave={() => { onHover?.(null); }}
          >
            <circle r={hitRadius} fill="transparent" />
            {press && <FocusRing radius={half} scale={scale} />}
            {isSelected && <SelectionRing radius={half} scale={scale} tone="waypoint" />}
            {node.symbol === destinationSymbol && !isSelected && <SelectionRing radius={half} scale={scale} tone="destination" />}
            <use
              href={`#${waypointSpriteId(node.symbol, node.type)}`}
              x={-half}
              y={-half}
              width={size}
              height={size}
            />
            {showBadges &&
              badgesFor(node.waypoint).map((badge) => {
                const bx = badge.corner[0] * half;
                const by = badge.corner[1] * half;
                return (
                  <use
                    key={badge.id}
                    className="lcars-map__badge"
                    href={`#${badge.id}`}
                    x={bx - badgeSize / 2}
                    y={by - badgeSize / 2}
                    width={badgeSize}
                    height={badgeSize}
                    onPointerEnter={() => { onBadgeHover?.({ id: badge.id, x: node.x + bx, y: node.y + by }); }}
                    onPointerLeave={() => { onBadgeHover?.(null); }}
                  />
                );
              })}
          </g>
        );
      })}
    </g>
  );
}
