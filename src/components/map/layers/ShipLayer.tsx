import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { SHIP_FAMILY_SIZE, roleBadgeId, shipFamily } from "../../../map/sprites/ships";
import type { ShipPosition } from "../../../map/systemLayout";
import type { Ship } from "../../../api/agentService";
import type { BadgeTip } from "../badgeTip";
import { FocusRing, SelectionRing } from "./SelectionRing";
import { pressKeys } from "./pressKeys";

const STATUS_COLOR: Record<string, string> = {
  DOCKED: "var(--status-docked)",
  IN_ORBIT: "var(--status-in-orbit)",
  IN_TRANSIT: "var(--status-in-transit)",
};

const STATUS_WORD: Record<string, string> = { DOCKED: "docked", IN_ORBIT: "in orbit", IN_TRANSIT: "in transit" };

const ROLE_BADGE_MIN_SCALE = 2;
const ROLE_BADGE_SCREEN_SIZE = 7;

/**
 * Hull tones inside the sprite are `currentColor`, so setting `color` here
 * tints the whole ship by nav status while the outline and engine glow stay put.
 *
 * With `onSelect`, every ship is a button: Tab reaches it, Enter and Space press it like a click, and its
 * `aria-label` is "<symbol> · <status>". Without it (a read-only map) a ship is plain drawing.
 * shortcut: Tab can land on a ship that is panned off-screen; upgrade by scrolling it into view on focus.
 */
export function ShipLayer({
  ships,
  scale,
  selectedSymbol,
  onSelect,
  onBadgeHover,
}: {
  ships: { ship: Ship; pos: ShipPosition }[];
  scale: number;
  selectedSymbol: string | null;
  onSelect?: (symbol: string, pos: ShipPosition) => void;
  onBadgeHover?: (tip: BadgeTip | null) => void;
}) {
  const showRole = scale >= ROLE_BADGE_MIN_SCALE;
  const badgeSize = screenToLocal(ROLE_BADGE_SCREEN_SIZE, scale);

  return (
    <g className="lcars-map__ships">
      {ships.map(({ ship, pos }) => {
        const family = shipFamily(ship.frame.symbol);
        const size = iconLocalSize(SHIP_FAMILY_SIZE[family], scale);
        const half = size / 2;
        const color = STATUS_COLOR[ship.nav.status] ?? "var(--lcars-text-dim)";
        const isSelected = ship.symbol === selectedSymbol;
        const badge = showRole ? roleBadgeId(ship.registration.role) : null;
        const press = onSelect ? () => { onSelect(ship.symbol, pos); } : undefined;

        return (
          <g
            key={ship.symbol}
            className={`lcars-map__ship${onSelect ? "" : " is-static"}`}
            transform={`translate(${String(pos.x)}, ${String(pos.y)})`}
            style={{ color }}
            {...(press && {
              role: "button",
              tabIndex: 0,
              "aria-label": `${ship.symbol} · ${STATUS_WORD[ship.nav.status] ?? ship.nav.status}`,
              "aria-pressed": isSelected,
              onClick: (e: { stopPropagation: () => void }) => {
                e.stopPropagation();
                press();
              },
              onKeyDown: pressKeys(press),
            })}
          >
            {/* Sprite-sized, with a floor so a probe stays catchable. No margin
                beyond that: ships park close to the body they orbit, so padding
                here goes straight back to covering it — which is what made
                bodies unclickable in the first place. */}
            <circle r={Math.max(half, screenToLocal(8, scale))} fill="transparent" />
            {press && <FocusRing radius={half} scale={scale} />}
            {isSelected && <SelectionRing radius={half} scale={scale} tone="ship" />}
            <g transform={`rotate(${String(pos.angle)})`}>
              <use href={`#ship-${family}`} x={-half} y={-half} width={size} height={size} />
            </g>
            {badge && (
              <use
                className="lcars-map__badge"
                href={`#${badge}`}
                x={half - badgeSize / 2}
                y={-half - badgeSize / 2}
                width={badgeSize}
                height={badgeSize}
                onPointerEnter={() => {
                  onBadgeHover?.({ id: badge, x: pos.x + half, y: pos.y - half });
                }}
                onPointerLeave={() => { onBadgeHover?.(null); }}
              />
            )}
          </g>
        );
      })}
    </g>
  );
}
