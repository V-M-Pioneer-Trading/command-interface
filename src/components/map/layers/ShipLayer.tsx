import { iconLocalSize, screenToLocal } from "../../../map/viewport";
import { CHIP_FONT_PX, CHIP_GAP_PX, CHIP_HEIGHT_PX, CROWD_PICKED_PX, CROWD_SPRITE_PX, chipWidthPx, drawsBig, numberOf, type Arranged } from "../../../map/shipCrowds";
import { paintedExtent, roleBadgeId, shipDrawing, type Extent } from "../../../map/sprites/ships";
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
  span,
  onSelect,
  onBadgeHover,
}: {
  ships: Arranged<Ship>[];
  scale: number;
  selectedSymbol: string | null;
  /** The canvas's left and right edge in base coordinates: a chip that would be cut off beside its ship goes under it. */
  span?: { left: number; right: number };
  onSelect?: (symbol: string, pos: ShipPosition) => void;
  onBadgeHover?: (tip: BadgeTip | null) => void;
}) {
  const showRole = scale >= ROLE_BADGE_MIN_SCALE;
  const badgeSize = screenToLocal(ROLE_BADGE_SCREEN_SIZE, scale);

  return (
    <g className="lcars-map__ships">
      {ships.map(({ ship, pos, label, compact }) => {
        const isSelected = ship.symbol === selectedSymbol;
        const { big, art, size, half } = drawnShip(ship, compact, isSelected, scale);
        // What the chip stays clear of: the hull's square (its rings go round it), and whatever the big view paints past it.
        const painted = big ? paintedExtent(art.id, size, pos.angle) : undefined;
        const clear = {
          left: Math.min(-half, painted?.left ?? 0),
          right: Math.max(half, painted?.right ?? 0),
          top: Math.min(-half, painted?.top ?? 0),
          bottom: Math.max(half, painted?.bottom ?? 0),
        };
        const text = label === "full" ? ship.symbol : numberOf(ship.symbol);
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
              clear={clear}
              scale={scale}
              picked={isSelected}
              onRing={compact}
              side={chipSide(pos, clear, chipWidthPx(text), scale, span)}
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

/** How large a ship is drawn: the sprite, the side of its square, and half the length of its hull. */
function drawnShip(ship: Ship, compact: boolean, picked: boolean, scale: number) {
  const big = drawsBig(compact, picked, scale);
  const art = shipDrawing(ship, big);
  // On a ring: the small size, or for the picked ship the one size of its big view there.
  const ringPx = big ? CROWD_PICKED_PX : CROWD_SPRITE_PX;
  const hull = compact ? screenToLocal(ringPx, scale) : iconLocalSize(art.hullPx, scale);
  return { big, art, size: hull * (art.drawPx / art.hullPx), half: hull / 2 };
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

/** The side of the chip beside a ship: away from its body, unless it would leave the canvas there (then 0, under it). */
function chipSide(pos: ShipPosition, clear: Extent, chipPx: number, scale: number, span: { left: number; right: number } | undefined): -1 | 0 | 1 {
  const side = pos.side ?? 1;
  const end = pos.x + (side > 0 ? clear.right : clear.left) + side * screenToLocal(CHIP_GAP_PX * 2 + chipPx, scale);
  return span && (end < span.left || end > span.right) ? 0 : side;
}

/** The ship's name pill in the ship group's own coordinates, at a counter-scaled size: above a ship on a ring, else beside it. */
function ShipChip({
  text,
  clear,
  scale,
  picked,
  onRing,
  side,
}: {
  text: string;
  /** What the chip stays outside of, round the ship's centre. */
  clear: Extent;
  scale: number;
  picked: boolean;
  /** The ship is on a crowd's ring. */
  onRing: boolean;
  /** Beside the ship, left or right; 0: under it. Not read on a ring. */
  side: -1 | 0 | 1;
}) {
  const width = screenToLocal(chipWidthPx(text), scale);
  const height = screenToLocal(CHIP_HEIGHT_PX, scale);
  // The picked ship's ring reaches past its hull: a chip beside it keeps clear of the ring too.
  const gap = screenToLocal(picked && !onRing ? CHIP_GAP_PX * 2 : CHIP_GAP_PX, scale);
  const x = onRing || side === 0 ? 0 : (side > 0 ? clear.right : clear.left) + side * (gap + width / 2);
  const y = onRing ? clear.top - gap - height / 2 : side === 0 ? clear.bottom + gap + height / 2 : 0;
  return (
    <g
      className={`lcars-map__ship-chip${picked ? " is-picked" : ""}`}
      fontSize={screenToLocal(CHIP_FONT_PX, scale)}
      // The picked ship's long name can lie over a neighbour on a ring (no space is reserved: a pick moves nothing): the
      // neighbour stays pickable. Only there: any other picked chip is part of its ship's button as usual.
      {...(picked && onRing && { style: { pointerEvents: "none" } })}
    >
      <rect x={x - width / 2} y={y - height / 2} width={width} height={height} rx={height / 2} />
      <text x={x} y={y} dominantBaseline="central">
        {text}
      </text>
    </g>
  );
}
