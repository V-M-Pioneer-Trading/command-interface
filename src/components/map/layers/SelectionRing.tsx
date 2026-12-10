import { screenToLocal } from "../../../map/viewport";

/** Who the ring marks. Colours are tokens in `SystemCanvas.css`: a picked ship orange, a picked waypoint white, a course's destination blue. */
export type RingTone = "ship" | "waypoint" | "destination";

/**
 * A ring with a soft glow around the icon it marks, drawn inside the scaled group, so stroke widths and the gap are
 * counter-scaled to stay the same on screen at any zoom. `radius` is the icon's own half size in local units.
 */
export function SelectionRing({ radius, scale, tone }: { radius: number; scale: number; tone: RingTone }) {
  const r = radius + screenToLocal(5, scale);
  return (
    <>
      <circle className={`lcars-map__glow lcars-map__glow--${tone}`} r={r} fill="none" strokeWidth={screenToLocal(9, scale)} />
      <circle className={`lcars-map__ring lcars-map__ring--${tone}`} r={r} fill="none" strokeWidth={screenToLocal(1.75, scale)} />
    </>
  );
}

/** The ring a focused node shows: Firefox draws no outline on an SVG `<g>`, so `:focus-visible` reveals this instead. */
export function FocusRing({ radius, scale }: { radius: number; scale: number }) {
  return (
    <circle
      className="lcars-map__focus-ring"
      r={radius + screenToLocal(7, scale)}
      fill="none"
      strokeWidth={screenToLocal(1.5, scale)}
      strokeDasharray={`${String(screenToLocal(3, scale))} ${String(screenToLocal(2, scale))}`}
    />
  );
}
