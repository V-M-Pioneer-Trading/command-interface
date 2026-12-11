import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { SHIP_FAMILY_SIZE, roleBadgeId, shipFamily, shipSpriteId } from "../../../map/sprites/ships";
import { statusWord } from "../../common/statusWords";
import type { ShipPosition } from "../../../map/systemLayout";
import type { Ship } from "../../../api/agentService";
import type { BadgeTip } from "../badgeTip";
import { FocusRing, SelectionRing } from "./SelectionRing";
import { pressAttributes } from "./pressKeys";

const STATUS_COLOR: Record<string, string> = {
  DOCKED: "var(--status-docked)",
  IN_ORBIT: "var(--status-in-orbit)",
  IN_TRANSIT: "var(--status-in-transit)",
};

const ROLE_BADGE_MIN_SCALE = 2;
const ROLE_BADGE_SCREEN_SIZE = 7;

const CHIP_FONT_PX = 10;
const CHIP_GAP_PX = 4;
// A chip is sized from its symbol's length (the font is not measurable in an SVG without a DOM round trip).
const CHIP_CHAR_PX = 6;
const CHIP_PAD_PX = 5;
const CHIP_HEIGHT_PX = CHIP_FONT_PX + 6;

/**
 * Hull tones inside the sprite are `currentColor`, so setting `color` here
 * tints the whole ship by nav status while the outline and engine glow stay put.
 *
 * A ship carries a chip with its full symbol, the picked one brighter, drawn inside the ship's own group: the chip is
 * part of the one control, so a click on it picks the ship and the focus ring covers it too.
 * shortcut: chips are placed one per ship with no collision handling, so 100 ships in one place pile up; upgrade by
 * hiding chips below a zoom, as waypoint labels do, if a fleet that size appears.
 *
 * With `onSelect`, every ship is a button: Tab reaches it, Enter and Space press it like a click, and its
 * `aria-label` is "<symbol> · <status>". Without it (a read-only map) a ship, chip included, is plain drawing.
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
            {...(press && pressAttributes(press, `${ship.symbol} · ${statusWord(ship.nav.status)}`, isSelected))}
          >
            {/* Sprite-sized, with a floor so a probe stays catchable. No margin
                beyond that: ships park close to the body they orbit, so padding
                here goes straight back to covering it — which is what made
                bodies unclickable in the first place. */}
            <circle r={Math.max(half, screenToLocal(8, scale))} fill="transparent" />
            {press && <FocusRing radius={half} scale={scale} />}
            {isSelected && <SelectionRing radius={half} scale={scale} tone="ship" />}
            <g transform={`rotate(${String(pos.angle)})`}>
              <use href={`#${shipSpriteId(ship.frame.symbol)}`} x={-half} y={-half} width={size} height={size} />
            </g>
            <ShipChip symbol={ship.symbol} half={half} scale={scale} picked={isSelected} />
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

/** The ship's name pill above its sprite, in the ship group's own coordinates, at a counter-scaled size. */
function ShipChip({ symbol, half, scale, picked }: { symbol: string; half: number; scale: number; picked: boolean }) {
  const width = screenToLocal(symbol.length * CHIP_CHAR_PX + CHIP_PAD_PX * 2, scale);
  const height = screenToLocal(CHIP_HEIGHT_PX, scale);
  const bottom = -half - screenToLocal(CHIP_GAP_PX, scale);
  return (
    <g className={`lcars-map__ship-chip${picked ? " is-picked" : ""}`} fontSize={screenToLocal(CHIP_FONT_PX, scale)}>
      <rect x={-width / 2} y={bottom - height} width={width} height={height} rx={height / 2} />
      <text y={bottom - height / 2} dominantBaseline="central">
        {symbol}
      </text>
    </g>
  );
}
