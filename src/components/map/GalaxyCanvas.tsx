import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { Ship } from "../../api/agentService";
import type { KnownSystem } from "../../api/navigationService";
import { useElementSize } from "../../hooks/useElementSize";
import { useMapViewport } from "../../hooks/useMapViewport";
import { cardAnchor } from "../../map/cardAnchor";
import {
  NAME_FONT_PX,
  NAME_HEIGHT_PX,
  NAME_TOP_PX,
  NOTE_FONT_PX,
  NOTE_HEIGHT_PX,
  nameWidthPx,
  noteWidthPx,
  placeGalaxyLabels,
} from "../../map/galaxyLabels";
import { GALAXY_NODE_RADIUS_PX, buildGalaxyLayout } from "../../map/galaxyLayout";
import { galaxyShips } from "../../map/galaxyShips";
import { CHIP_FONT_PX } from "../../map/shipCrowds";
import { MAP_FIT_PADDING } from "../../map/systemLayout";
import { ZOOM_STEP, screenToLocal } from "../../map/viewport";
import { MapControls } from "./MapControls";
import { navigateAttributes } from "./layers/pressKeys";
import "./SystemCanvas.css";
import "./GalaxyCanvas.css";

/** The home ring sits this far outside the point, screen px: a 2px ring past a 2px dark edge. */
const HOME_RING_GAP_PX = 3;
const HOME_RING_PX = GALAXY_NODE_RADIUS_PX + HOME_RING_GAP_PX;
/** Room kept at the sides, beyond the fit padding: a name label is centred over its point and is wider than the padding. */
const LABEL_ROOM_PX = 72;
const GALAXY_PADDING_PX = MAP_FIT_PADDING + LABEL_ROOM_PX;
/** A gate line's dash and its gap, in line widths. */
const GATE_DASH_WIDTHS = 4;

export const NOT_CHARTED_LABEL = "not charted";
const LEVEL_NAME = "Galaxy";
/** The ship badge sits on its point's upper right corner, screen px. */
const BADGE_CENTRE_PX = 7;
const BADGE_HEIGHT_PX = 12;
const BADGE_FONT_PX = 9;
const badgeWidthPx = (count: number): number => Math.max(BADGE_HEIGHT_PX, String(count).length * 5 + 7);

/** Room between a point's ring and its card, px. */
const CARD_MARGIN_PX = 14;
/** The picked ring sits this far outside the own-system ring, px. */
const RING_GAP_PX = 4;

const nameOf = (n: { symbol: string; home: boolean }): string => (n.home ? `${n.symbol} · home` : n.symbol);

/** What a caller that picks systems marks: the ship's own system (orange ring) and the picked one (white ring). */
interface GalaxyMarks {
  own: string | null;
  picked: string | null;
}

/**
 * The galaxy level: the known systems as points with their name under them, the home system with the thicker ring, one thin dashed
 * line per gate connection, a system that is not charted dim and labelled "not charted" (it cannot be opened: no button,
 * no focus, a click does nothing), and the ships layer: per charted system one block per kind of work with its count, or
 * up to three ships named. `shown` is the system whose name is white (the one last shown; without it, `marks.own`).
 * The geometry is `map/galaxyLayout`, `map/galaxyShips` and `map/galaxyLabels`; this only draws it. Pan and zoom
 * work as on a system's map and never send a request: nothing here reads anything, it gets its data as props.
 *
 * A click, Enter or Space on a charted system calls `onOpen` with its symbol. `kindOrder` orders the blocks, `kindOf`
 * says a ship's kind of work. `overlay` is drawn over the map (a note).
 *
 * Optional, for a caller that picks a system (the Ship screen's Fly, meta#399); without them the drawing is unchanged:
 * `marks` rings the ship's own system (orange) and the picked one (white), `card` is a system's card drawn beside its
 * point (placed by `map/cardAnchor`, no pointer events), `bar` goes in a row under the map after the zoom buttons, and a
 * click on empty map calls `onClear`.
 */
export function GalaxyCanvas({
  systems,
  ships,
  home,
  shown,
  kindOf,
  kindOrder,
  onOpen,
  overlay,
  marks,
  card,
  bar,
  onClear,
}: {
  systems: readonly KnownSystem[];
  ships: readonly Ship[];
  home: string | null;
  shown?: string | null;
  kindOf: (shipSymbol: string) => string;
  kindOrder: readonly string[];
  onOpen: (symbol: string) => void;
  overlay?: ReactNode;
  marks?: GalaxyMarks;
  card?: { symbol: string; children: ReactNode };
  bar?: ReactNode;
  onClear?: () => void;
}) {
  const { ref: canvasRef, size } = useElementSize();
  const { width, height } = size;
  const layout = useMemo(
    () => buildGalaxyLayout(systems, { width, height, padding: GALAXY_PADDING_PX }, home),
    [systems, width, height, home],
  );
  const { view, isDragging, svgRef, zoomBy, reset, bind } = useMapViewport({ width, height, fit: layout.fit });

  // Only charted systems with a point carry a ships layer.
  const shipLayer = useMemo(
    () => new Map(galaxyShips(layout.nodes.filter((n) => n.charted), ships, kindOf, kindOrder).map((s) => [s.system, s])),
    [layout, ships, kindOf, kindOrder],
  );

  const current = shown ?? marks?.own ?? null;
  const labels = useMemo(
    () =>
      placeGalaxyLabels(
        layout.nodes.map((n) => ({ ...n, label: nameOf(n), ships: shipLayer.get(n.symbol) })),
        view.scale,
        current,
      ),
    [layout, shipLayer, view.scale, current],
  );

  const unit = screenToLocal(1, view.scale);
  // The system whose point on the top layer the pointer is on: its left-out name shows, as when its own parts are.
  const [pointed, setPointed] = useState<string | null>(null);
  const ready = width > 0 && height > 0;
  const cardNode = card === undefined ? undefined : layout.nodes.find((n) => n.symbol === card.symbol);
  const cardAt =
    cardNode === undefined || !ready
      ? undefined
      : cardAnchor({ x: cardNode.x * view.scale + view.tx, y: cardNode.y * view.scale + view.ty }, { width, height }, HOME_RING_PX + CARD_MARGIN_PX);
  const zoom = {
    scale: view.scale,
    onZoomIn: () => { zoomBy(ZOOM_STEP); },
    onZoomOut: () => { zoomBy(1 / ZOOM_STEP); },
    onReset: reset,
    level: LEVEL_NAME,
  };

  const canvas = (
    <div className="lcars-system-map__canvas lcars-galaxy__ground" ref={canvasRef}>
      {ready && (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          viewBox={`0 0 ${String(width)} ${String(height)}`}
          className={`lcars-system-map__svg lcars-galaxy${isDragging ? " is-dragging" : ""}`}
          tabIndex={0}
          aria-label="Galaxy"
          {...(onClear && { onClick: () => { onClear(); } })}
          {...bind}
        >
          <g transform={`translate(${String(view.tx)},${String(view.ty)}) scale(${String(view.scale)})`}>
            <g className="lcars-galaxy__gates">
              {layout.gates.map((g) => (
                <line
                  key={`${g.a}|${g.b}`}
                  className="lcars-galaxy__gate"
                  data-gate={`${g.a}|${g.b}`}
                  x1={g.x1}
                  y1={g.y1}
                  x2={g.x2}
                  y2={g.y2}
                  strokeWidth={unit}
                  strokeDasharray={`${String(unit * GATE_DASH_WIDTHS)} ${String(unit * GATE_DASH_WIDTHS)}`}
                />
              ))}
            </g>
            {layout.nodes.map((n) => {
              const here = shipLayer.get(n.symbol);
              const shipCount = n.charted ? (here?.total ?? 0) : 0;
              const own = marks?.own === n.symbol;
              const picked = marks?.picked === n.symbol;
              const label = nameOf(n);
              const at = labels.get(n.symbol);
              const noteTop = NAME_TOP_PX + NAME_HEIGHT_PX;
              const open = n.charted ? () => { onOpen(n.symbol); } : undefined;
              const aria = n.charted
                ? `${n.symbol}${n.home ? ", home system" : ""}${own ? ", your ship's system" : ""}${picked ? ", picked" : ""}, ${shipCount === 0 ? "no ships" : `${String(shipCount)} ship${shipCount === 1 ? "" : "s"}`}`
                : `${n.symbol}, ${NOT_CHARTED_LABEL}: cannot be opened`;
              return (
                <g
                  key={n.symbol}
                  className={`lcars-galaxy__system${n.charted ? "" : " is-dim"}${current === n.symbol ? " is-shown" : ""}${pointed === n.symbol ? " is-pointed" : ""}`}
                  data-system={n.symbol}
                  transform={`translate(${String(n.x)}, ${String(n.y)}) scale(${String(unit)})`}
                  {...(open ? navigateAttributes(open, aria) : { role: "img", "aria-label": aria })}
                >
                  {!n.charted && <title>{`${n.symbol} is ${NOT_CHARTED_LABEL} yet`}</title>}
                  {/* The hit area: a click near the point counts. */}
                  <circle r={n.hitRadius} fill="transparent" />
                  {n.home && <circle className="lcars-galaxy__home" r={HOME_RING_PX} />}
                  {own && <circle className="lcars-galaxy__own" r={HOME_RING_PX} />}
                  {picked && <circle className="lcars-galaxy__picked" r={HOME_RING_PX + RING_GAP_PX} />}
                  <circle className="lcars-galaxy__point" r={GALAXY_NODE_RADIUS_PX} />
                  <g
                    className={`lcars-galaxy__label${at?.side === "none" ? " is-crowded" : ""}`}
                    {...(at && at.dy !== 0 && { transform: `translate(0, ${String(at.dy)})` })}
                  >
                    <rect className="lcars-galaxy__plate" x={-nameWidthPx(label) / 2} y={NAME_TOP_PX} width={nameWidthPx(label)} height={NAME_HEIGHT_PX} />
                    <text className="lcars-galaxy__name" y={NAME_TOP_PX + NAME_HEIGHT_PX / 2} dominantBaseline="central" fontSize={NAME_FONT_PX}>
                      {label}
                    </text>
                    {!n.charted && (
                      <>
                        <rect className="lcars-galaxy__plate" x={-noteWidthPx(NOT_CHARTED_LABEL) / 2} y={noteTop} width={noteWidthPx(NOT_CHARTED_LABEL)} height={NOTE_HEIGHT_PX} />
                        <text className="lcars-galaxy__note" y={noteTop + NOTE_HEIGHT_PX / 2} dominantBaseline="central" fontSize={NOTE_FONT_PX}>
                          {NOT_CHARTED_LABEL}
                        </text>
                      </>
                    )}
                    <g className={`lcars-galaxy__ships${at?.ships === false ? " is-crowded" : ""}`}>
                      {here?.blocks.map((b) => (
                        <g key={b.kind} className={`lcars-map__crowd-block lcars-kind-dot--${b.kind}`}>
                          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={b.h / 2} />
                          <text x={b.x + b.w / 2} y={b.y + b.h / 2} dominantBaseline="central" fontSize={CHIP_FONT_PX}>
                            {b.count}
                          </text>
                        </g>
                      ))}
                      {here?.named.map((s) => (
                        <g key={s.symbol} className={`lcars-map__ship-chip lcars-galaxy__ship lcars-kind-dot--${s.kind}`} fontSize={CHIP_FONT_PX}>
                          <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.h / 2} />
                          <text x={s.x + s.w / 2} y={s.y + s.h / 2} dominantBaseline="central">
                            {s.symbol}
                          </text>
                        </g>
                      ))}
                    </g>
                  </g>
                </g>
              );
            })}
            {/* Over every name: each point once more, so no name hides it or takes its press, then the ship badges. The
                buttons are the systems above; this layer is for the eye and the pointer only. */}
            <g className="lcars-galaxy__top" aria-hidden="true">
              {layout.nodes.map((n) => (
                <g
                  key={n.symbol}
                  className={`lcars-galaxy__over${n.charted ? "" : " is-dim"}`}
                  data-point={n.symbol}
                  transform={`translate(${String(n.x)}, ${String(n.y)}) scale(${String(unit)})`}
                  onMouseEnter={() => { setPointed(n.symbol); }}
                  onMouseLeave={() => { setPointed(null); }}
                  {...(n.charted && { onClick: (e: MouseEvent) => { e.stopPropagation(); onOpen(n.symbol); } })}
                >
                  {!n.charted && <title>{`${n.symbol} is ${NOT_CHARTED_LABEL} yet`}</title>}
                  <circle className="lcars-galaxy__point" r={GALAXY_NODE_RADIUS_PX} />
                </g>
              ))}
              {layout.nodes.map((n) => {
                const count = shipLayer.get(n.symbol)?.total;
                if (count === undefined || labels.get(n.symbol)?.badge !== true) return null;
                const w = badgeWidthPx(count);
                return (
                  <g
                    key={n.symbol}
                    className="lcars-map__crowd-block lcars-galaxy__badge"
                    data-total={n.symbol}
                    transform={`translate(${String(n.x)}, ${String(n.y)}) scale(${String(unit)})`}
                  >
                    <rect x={BADGE_CENTRE_PX - w / 2} y={-BADGE_CENTRE_PX - BADGE_HEIGHT_PX / 2} width={w} height={BADGE_HEIGHT_PX} rx={BADGE_HEIGHT_PX / 2} />
                    <text x={BADGE_CENTRE_PX} y={-BADGE_CENTRE_PX} dominantBaseline="central" fontSize={BADGE_FONT_PX}>
                      {count}
                    </text>
                  </g>
                );
              })}
            </g>
          </g>
        </svg>
      )}
      {card !== undefined && cardAt !== undefined && (
        <div className={`lcars-map__card is-${cardAt.side}`} style={{ left: `${String(cardAt.left)}px`, top: `${String(cardAt.top)}px` }}>
          {card.children}
        </div>
      )}
      {ready && !bar && <MapControls {...zoom} />}
      {overlay}
    </div>
  );

  if (!bar) return canvas;
  return (
    <div className="lcars-system-canvas">
      {canvas}
      <div className="lcars-system-canvas__bar">
        {ready && <MapControls inline {...zoom} />}
        {bar}
      </div>
    </div>
  );
}
