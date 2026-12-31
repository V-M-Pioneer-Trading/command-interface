import { MAX_SCALE, MIN_SCALE } from "../../map/viewport";

/**
 * Zoom affordances for trackpads (where wheel-zoom is fiddly) and for
 * discoverability — the map also takes wheel, drag, and arrows/+/-/0 from the
 * keyboard. (Double-click zoom was removed: it swallowed the second click of
 * anyone double-clicking a waypoint.)
 */
export function MapControls({
  scale,
  onZoomIn,
  onZoomOut,
  onReset,
  inline = false,
  zoomOutAtFit = false,
  level,
}: {
  scale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  /** Under the map in the row of its bar, not floating over its corner. The group is the same row either way: out, level, in, fit. */
  inline?: boolean;
  /** Keeps Zoom out enabled at the fit (the caller's `onZoomOut` leaves the level there). Default: disabled at the fit, as for every other map. */
  zoomOutAtFit?: boolean;
  /** A level's name between Zoom out and Zoom in, in place of the zoom factor (the galaxy). */
  level?: string;
}) {
  return (
    <div role="group" aria-label="Zoom" className={`lcars-map__controls${inline ? " lcars-map__controls--bar" : ""}`}>
      <button
        type="button"
        className="lcars-map__control"
        onClick={onZoomOut}
        disabled={scale <= MIN_SCALE && !zoomOutAtFit}
        title="Zoom out"
        aria-label="Zoom out"
      >
        −
      </button>
      <span className="lcars-map__zoom-readout">{level ?? `${scale.toFixed(1)}x`}</span>
      <button
        type="button"
        className="lcars-map__control"
        onClick={onZoomIn}
        disabled={scale >= MAX_SCALE}
        title="Zoom in"
        aria-label="Zoom in"
      >
        +
      </button>
      <button
        type="button"
        className="lcars-map__control"
        onClick={onReset}
        disabled={scale === MIN_SCALE}
        title="Fit system"
        aria-label="Fit system"
      >
        ⌂
      </button>
    </div>
  );
}
