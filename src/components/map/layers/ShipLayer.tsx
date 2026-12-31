import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { CHIP_FONT_PX, CROWD_SPRITE_PX, type Arranged } from "../../../map/shipCrowds";
import { roleBadgeId, shipDrawing } from "../../../map/sprites/ships";
import { chipAt, chipOf, chipSize, drawnShip, type ChipAt } from "../chipPlace";
import { statusWord } from "../../common/statusWords";
import type { ShipPosition } from "../../../map/systemLayout";
import type { Ship } from "../../../api/agentService";
import type { BadgeTip } from "../badgeTip";
import { FocusRing, SelectionRing } from "./SelectionRing";
import { pressAttributes } from "./pressKeys";

const ROLE_BADGE_MIN_SCALE = 2;
const ROLE_BADGE_SCREEN_SIZE = 7;

/**
 * A ship carries a chip, the picked one brighter, drawn inside the ship's own group: the chip is part of the one
 * control, so a click on it picks the ship and the focus ring covers it too. `label` says what the chip reads: the
 * full symbol, or only its number for a ship on a ring round a crowded body (`arrangeShips`, which also keeps the
 * chips apart); such a ship is drawn at one small size, with its chip above it. Any other ship's chip is beside its
 * sprite, never over it, on the side away from the body it parks at; where that side would leave the canvas, under it.
 *
 * The picked ship, and every ship named in full once the map is zoomed in (`drawsBig`), is the big top view with what
 * is fitted on the hull; its chip clears everything that view paints. The big art takes no pointer events, so it never
 * covers a body or a neighbour: it is pressed where nothing else is, on the shape `ShipHulls` puts under them all.
 *
 * With `onSelect`, every ship is a button: Tab reaches it, Enter and Space press it like a click, and its
 * `aria-label` is "<symbol> · <status>". Without it (a read-only map) a ship, chip included, is plain drawing.
 * shortcut: Tab can land on a ship that is panned off-screen; upgrade by scrolling it into view on focus.
 */
export function ShipLayer({
  ships,
  scale,
  selectedSymbol,
  places,
  onSelect,
  onBadgeHover,
}: {
  ships: Arranged<Ship>[];
  scale: number;
  selectedSymbol: string | null;
  /** Where each chip goes (`placeChips`); without one it is at its ship's right, above it on a ring. */
  places?: ReadonlyMap<string, ChipAt>;
  onSelect?: (symbol: string, pos: ShipPosition) => void;
  onBadgeHover?: (tip: BadgeTip | null) => void;
}) {
  const showRole = scale >= ROLE_BADGE_MIN_SCALE;
  const badgeSize = screenToLocal(ROLE_BADGE_SCREEN_SIZE, scale);

  return (
    <g className="lcars-map__ships">
      {ships.map((arranged) => {
        const { ship, pos, compact } = arranged;
        const isSelected = ship.symbol === selectedSymbol;
        const { big, art, size, half } = drawnShip(ship, compact, isSelected, scale);
        const { text, clear } = chipOf(arranged, isSelected, scale);
        // A big ship keeps the small one's room to click (on a ring, the ring ship's), so neighbours stay pickable.
        const small = compact ? screenToLocal(CROWD_SPRITE_PX, scale) : iconLocalSize(shipDrawing(ship, false).hullPx, scale);
        const badge = showRole ? roleBadgeId(ship.registration.role) : null;
        const press = onSelect ? () => { onSelect(ship.symbol, pos); } : undefined;

        return (
          <g
            key={ship.symbol}
            className={`lcars-map__ship${onSelect ? "" : " is-static"}`}
            transform={`translate(${String(pos.x)}, ${String(pos.y)})`}
            {...(press && pressAttributes(press, `${ship.symbol} · ${statusWord(ship.nav.status)}`, isSelected))}
          >
            {/* Sprite-sized, with a floor so a probe stays catchable. No margin
                beyond that: ships park close to the body they orbit, so padding
                here goes straight back to covering it — which is what made
                bodies unclickable in the first place. */}
            <circle r={Math.max(small / 2, screenToLocal(8, scale))} fill="transparent" />
            {press && <FocusRing radius={half} scale={scale} />}
            {isSelected && <SelectionRing radius={half} scale={scale} tone="ship" />}
            <g transform={`rotate(${String(pos.angle)})`}>
              <use
                href={`#${art.id}`}
                x={-size / 2}
                y={-size / 2}
                width={size}
                height={size}
                {...(big && { style: { pointerEvents: "none" } })}
              />
            </g>
            <ShipChip
              text={text}
              at={places?.get(ship.symbol) ?? chipAt(text, clear, scale, isSelected, compact, compact ? "above" : "right")}
              scale={scale}
              picked={isSelected}
              onRing={compact}
            />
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

/**
 * What a big ship paints, as a press on that ship: invisible, and drawn under the bodies, the crowds and every ship, so
 * each of those stays clickable over it. A mouse's way only: the ship's button in `ShipLayer` is what Tab reaches.
 */
export function ShipHulls({
  ships,
  scale,
  selectedSymbol,
  onSelect,
}: {
  ships: Arranged<Ship>[];
  scale: number;
  selectedSymbol: string | null;
  onSelect: (symbol: string, pos: ShipPosition) => void;
}) {
  return (
    <g className="lcars-map__ship-hulls" aria-hidden="true">
      {ships.map(({ ship, pos, compact }) => {
        const { big, art, size } = drawnShip(ship, compact, ship.symbol === selectedSymbol, scale);
        if (!big) return null;
        return (
          <use
            key={ship.symbol}
            data-ship-hull={ship.symbol}
            href={`#${art.id}`}
            x={-size / 2}
            y={-size / 2}
            width={size}
            height={size}
            opacity={0}
            transform={`translate(${String(pos.x)}, ${String(pos.y)}) rotate(${String(pos.angle)})`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(ship.symbol, pos);
            }}
          />
        );
      })}
    </g>
  );
}
/**
 * The name chips once more, over the places' words: paint only, so a press lands where it did (the words take none
 * either). The button's own chip lies under this copy. Hidden while a ship has the keyboard's focus (CSS), so the
 * focused chip shows its tone.
 */
export function ShipChips({
  ships,
  scale,
  selectedSymbol,
  places,
}: {
  ships: readonly Arranged<Ship>[];
  scale: number;
  selectedSymbol: string | null;
  places: ReadonlyMap<string, ChipAt>;
}) {
  return (
    <g className="lcars-map__chips-over" aria-hidden="true">
      {ships.map((arranged) => {
        const { ship, pos, compact } = arranged;
        const isSelected = ship.symbol === selectedSymbol;
        const at = places.get(ship.symbol);
        if (!at) return null;
        return (
          <g key={ship.symbol} transform={`translate(${String(pos.x)}, ${String(pos.y)})`}>
            <ShipChip text={chipOf(arranged, isSelected, scale).text} at={at} scale={scale} picked={isSelected} onRing={compact} copy />
          </g>
        );
      })}
    </g>
  );
}

/** The ship's name pill in the ship group's own coordinates, at a counter-scaled size. */
function ShipChip({
  text,
  at: { x, y },
  scale,
  picked,
  onRing,
  copy = false,
}: {
  text: string;
  at: ChipAt;
  scale: number;
  picked: boolean;
  /** The ship is on a crowd's ring. */
  onRing: boolean;
  /** The paint-only copy over the words (`ShipChips`). */
  copy?: boolean;
}) {
  const { width, height } = chipSize(text, scale);
  return (
    <g
      className={`${copy ? "lcars-map__chip-copy" : "lcars-map__ship-chip"}${picked ? " is-picked" : ""}`}
      fontSize={screenToLocal(CHIP_FONT_PX, scale)}
      // The picked ship's long name can lie over a neighbour on a ring (no space is reserved: a pick moves nothing): the
      // neighbour stays pickable. Only there: any other picked chip is part of its ship's button as usual.
      {...(picked && onRing && !copy && { style: { pointerEvents: "none" } })}
    >
      <rect x={x - width / 2} y={y - height / 2} width={width} height={height} rx={height / 2} />
      <text x={x} y={y} dominantBaseline="central">
        {text}
      </text>
    </g>
  );
}
