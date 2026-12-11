import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { CHIP_FONT_PX, CHIP_GAP_PX, CHIP_HEIGHT_PX, CROWD_SPRITE_PX, chipWidthPx, numberOf, type Arranged } from "../../../map/shipCrowds";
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

/**
 * Hull tones inside the sprite are `currentColor`, so setting `color` here
 * tints the whole ship by nav status while the outline and engine glow stay put.
 *
 * A ship carries a chip, the picked one brighter, drawn inside the ship's own group: the chip is part of the one
 * control, so a click on it picks the ship and the focus ring covers it too. `label` says what the chip reads: the
 * full symbol, or only its number for a ship on a ring round a crowded body (`arrangeShips`, which also keeps the
 * chips apart); such a ship is drawn at one small size.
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
  ships: Arranged<Ship>[];
  scale: number;
  selectedSymbol: string | null;
  onSelect?: (symbol: string, pos: ShipPosition) => void;
  onBadgeHover?: (tip: BadgeTip | null) => void;
}) {
  const showRole = scale >= ROLE_BADGE_MIN_SCALE;
  const badgeSize = screenToLocal(ROLE_BADGE_SCREEN_SIZE, scale);

  return (
    <g className="lcars-map__ships">
      {ships.map(({ ship, pos, label, compact }) => {
        const family = shipFamily(ship.frame.symbol);
        const size = compact ? screenToLocal(CROWD_SPRITE_PX, scale) : iconLocalSize(SHIP_FAMILY_SIZE[family], scale);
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
            <ShipChip text={label === "full" ? ship.symbol : numberOf(ship.symbol)} half={half} scale={scale} picked={isSelected} onRing={compact} />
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
function ShipChip({
  text,
  half,
  scale,
  picked,
  onRing,
}: {
  text: string;
  half: number;
  scale: number;
  picked: boolean;
  /** The ship is on a crowd's ring (drawn small). */
  onRing: boolean;
}) {
  const width = screenToLocal(chipWidthPx(text), scale);
  const height = screenToLocal(CHIP_HEIGHT_PX, scale);
  const bottom = -half - screenToLocal(CHIP_GAP_PX, scale);
  return (
    <g
      className={`lcars-map__ship-chip${picked ? " is-picked" : ""}`}
      fontSize={screenToLocal(CHIP_FONT_PX, scale)}
      // The picked ship's long name can lie over a neighbour on a ring (no space is reserved: a pick moves nothing): the
      // neighbour stays pickable. Only there: any other picked chip is part of its ship's button as usual.
      {...(picked && onRing && { style: { pointerEvents: "none" } })}
    >
      <rect x={-width / 2} y={bottom - height} width={width} height={height} rx={height / 2} />
      <text y={bottom - height / 2} dominantBaseline="central">
        {text}
      </text>
    </g>
  );
}
