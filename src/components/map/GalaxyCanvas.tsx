import { useMemo, type ReactNode } from "react";
import type { Ship } from "../../api/agentService";
import type { KnownSystem } from "../../api/navigationService";
import { useElementSize } from "../../hooks/useElementSize";
import { useMapViewport } from "../../hooks/useMapViewport";
import { GALAXY_NODE_RADIUS_PX, buildGalaxyLayout } from "../../map/galaxyLayout";
import { galaxyShips } from "../../map/galaxyShips";
import { CHIP_FONT_PX } from "../../map/shipCrowds";
import { MAP_FIT_PADDING } from "../../map/systemLayout";
import { ZOOM_STEP, screenToLocal } from "../../map/viewport";
import { MapControls } from "./MapControls";
import { navigateAttributes } from "./layers/pressKeys";
import "./SystemCanvas.css";
import "./GalaxyCanvas.css";

/** The home ring sits this far outside the point, screen px. */
const HOME_RING_GAP_PX = 5;
const HOME_RING_PX = GALAXY_NODE_RADIUS_PX + HOME_RING_GAP_PX;
const LABEL_GAP_PX = 8;
/** A system's name is a little larger than a ship chip's text. */
const NAME_FONT_EXTRA_PX = 2;
/** Room kept at the sides, beyond the fit padding: a name label is centred over its point and is wider than the padding. */
const LABEL_ROOM_PX = 72;
const GALAXY_PADDING_PX = MAP_FIT_PADDING + LABEL_ROOM_PX;
/** A gate line's dash and its gap, in line widths. */
const GATE_DASH_WIDTHS = 4;

export const NOT_CHARTED_LABEL = "not charted";

/**
 * The galaxy level: the known systems as points with their name, the home system with the thicker ring, one thin dashed
 * line per gate connection, a system that is not charted dim and labelled "not charted" (it cannot be opened: no button,
 * no focus, a click does nothing), and the ships layer: per charted system one block per kind of work with its count, or
 * up to three ships named. The geometry is `map/galaxyLayout` and `map/galaxyShips`; this only draws it. Pan and zoom
 * work as on a system's map and never send a request: nothing here reads anything, it gets its data as props.
 *
 * A click, Enter or Space on a charted system calls `onOpen` with its symbol. `kindOrder` orders the blocks, `kindOf`
 * says a ship's kind of work. `overlay` is drawn over the map (a note).
 */
export function GalaxyCanvas({
  systems,
  ships,
  home,
  kindOf,
  kindOrder,
  onOpen,
  overlay,
}: {
  systems: readonly KnownSystem[];
  ships: readonly Ship[];
  home: string | null;
  kindOf: (shipSymbol: string) => string;
  kindOrder: readonly string[];
  onOpen: (symbol: string) => void;
  overlay?: ReactNode;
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

  const unit = screenToLocal(1, view.scale);
  const ready = width > 0 && height > 0;

  return (
    <div className="lcars-system-map__canvas" ref={canvasRef}>
      {ready && (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          viewBox={`0 0 ${String(width)} ${String(height)}`}
          className={`lcars-system-map__svg lcars-galaxy${isDragging ? " is-dragging" : ""}`}
          tabIndex={0}
          aria-label="Galaxy"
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
              const label = n.home ? `${n.symbol} · home` : n.symbol;
              const open = n.charted ? () => { onOpen(n.symbol); } : undefined;
              const aria = n.charted
                ? `${n.symbol}${n.home ? ", home system" : ""}, ${shipCount === 0 ? "no ships" : `${String(shipCount)} ship${shipCount === 1 ? "" : "s"}`}`
                : `${n.symbol}, ${NOT_CHARTED_LABEL}: cannot be opened`;
              return (
                <g
                  key={n.symbol}
                  className={`lcars-galaxy__system${n.charted ? "" : " is-dim"}`}
                  data-system={n.symbol}
                  transform={`translate(${String(n.x)}, ${String(n.y)}) scale(${String(unit)})`}
                  {...(open ? navigateAttributes(open, aria) : { role: "img", "aria-label": aria })}
                >
                  {!n.charted && <title>{`${n.symbol} is ${NOT_CHARTED_LABEL} yet`}</title>}
                  {/* The hit area: a click near the point counts. */}
                  <circle r={n.hitRadius} fill="transparent" />
                  {n.home && <circle className="lcars-galaxy__home" r={HOME_RING_PX} />}
                  <circle className="lcars-galaxy__point" r={GALAXY_NODE_RADIUS_PX} />
                  <text className="lcars-galaxy__name" y={-(HOME_RING_PX + LABEL_GAP_PX)} fontSize={CHIP_FONT_PX + NAME_FONT_EXTRA_PX}>
                    {label}
                    {!n.charted && <tspan className="lcars-galaxy__note">{` · ${NOT_CHARTED_LABEL}`}</tspan>}
                  </text>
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
              );
            })}
          </g>
        </svg>
      )}
      {ready && (
        <MapControls
          scale={view.scale}
          onZoomIn={() => { zoomBy(ZOOM_STEP); }}
          onZoomOut={() => { zoomBy(1 / ZOOM_STEP); }}
          onReset={reset}
        />
      )}
      {overlay}
    </div>
  );
}
