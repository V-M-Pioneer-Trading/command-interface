/**
 * Pure viewport math for a pannable/zoomable 2D map.
 *
 * Deliberately knows nothing about systems, waypoints or ships — it only deals
 * in "world" coordinates (whatever a layout module emits), "base" coordinates
 * (world projected to fit the container at scale 1) and "screen" pixels. A
 * future sector map reuses this file unchanged and supplies its own layout.
 *
 *   base   = project(fit, worldX, worldY)
 *   screen = base * view.scale + (view.tx, view.ty)
 *
 * Render-side we keep the whole scene inside one `<g transform>` so panning
 * touches a single attribute, and counter-scale individual sizes with
 * `iconLocalSize` / `screenToLocal` instead of letting them ride the transform.
 */

export const MIN_SCALE = 1;
// Before the radial compression (`compress.ts`), a real 93-waypoint system put
// distinct bodies ~1.7px apart at fit-to-system, which 8x could not pull past
// their own icon widths. Compression spreads the inner waypoints, but belts and
// bodies a few dozen units apart (X1-PZ26's gas giant and fuel station: 38
// units) still touch at fit-to-system, and 32x is what resolves them.
export const MAX_SCALE = 32;
// Sized so fit-to-system → max is ~13 notches rather than ~19.
export const ZOOM_STEP = 1.3;

/**
 * Icons grow with zoom, but sub-linearly: at MAX_SCALE (32x) spacing is 32x
 * wider while an icon is only 32^0.3 ≈ 2.8x bigger, so crowded waypoints
 * separate instead of scaling together — a net ~11x separation gain.
 */
export const ICON_ZOOM_EXPONENT = 0.3;

export interface View {
  scale: number;
  tx: number;
  ty: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Projection parameters from `computeFit`, consumed by `project`. */
export interface Fit {
  k: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export const IDENTITY_VIEW: View = { scale: 1, tx: 0, ty: 0 };

export function computeBounds(points: readonly Point[] | null | undefined): Bounds | null {
  if (!points || points.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

/**
 * Fit `bounds` into a width x height container, preserving aspect ratio.
 * Returns the projection parameters consumed by `project`.
 */
export function computeFit(bounds: Bounds | null, width: number, height: number, padding = 0): Fit {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const pad = Math.min(padding, Math.min(w, h) / 2 - 1);
  const drawableW = Math.max(w - pad * 2, 1);
  const drawableH = Math.max(h - pad * 2, 1);

  if (!bounds) return { k: 1, cx: 0, cy: 0, width: w, height: h };

  const spanX = Math.max(bounds.maxX - bounds.minX, 1);
  const spanY = Math.max(bounds.maxY - bounds.minY, 1);
  return {
    k: Math.min(drawableW / spanX, drawableH / spanY),
    cx: (bounds.minX + bounds.maxX) / 2,
    cy: (bounds.minY + bounds.maxY) / 2,
    width: w,
    height: h,
  };
}

/** World coordinates → base coordinates (container pixels at scale 1). */
export function project(fit: Fit, x: number, y: number): Point {
  return {
    x: fit.width / 2 + (x - fit.cx) * fit.k,
    y: fit.height / 2 + (y - fit.cy) * fit.k,
  };
}

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/**
 * Keep the scaled content covering the container: at scale 1 there is nothing
 * to pan to, so both offsets pin to 0.
 */
export function clampPan(
  tx: number,
  ty: number,
  scale: number,
  width: number,
  height: number,
): { tx: number; ty: number } {
  const minX = width * (1 - scale);
  const minY = height * (1 - scale);
  return {
    tx: Math.min(0, Math.max(minX, tx)),
    ty: Math.min(0, Math.max(minY, ty)),
  };
}

/** Zoom by `factor` keeping the point under (cx, cy) screen px fixed. */
export function zoomAt(
  view: View,
  cx: number,
  cy: number,
  factor: number,
  width: number,
  height: number,
): View {
  const scale = clampScale(view.scale * factor);
  if (scale === view.scale) return view;
  const ratio = scale / view.scale;
  const { tx, ty } = clampPan(
    cx - (cx - view.tx) * ratio,
    cy - (cy - view.ty) * ratio,
    scale,
    width,
    height,
  );
  return { scale, tx, ty };
}

/** Zoom by `factor` about the container centre. */
export function zoomCentered(view: View, factor: number, width: number, height: number): View {
  return zoomAt(view, width / 2, height / 2, factor, width, height);
}

export function panBy(view: View, dx: number, dy: number, width: number, height: number): View {
  const { tx, ty } = clampPan(view.tx + dx, view.ty + dy, view.scale, width, height);
  return { ...view, tx, ty };
}

/**
 * The view after the container (and with it the fit) changed from `from` to `to`: the world point that was under the
 * container's centre stays under it, `scale` is unchanged, then the pan clamp applies. Same size and fit: the same view.
 */
export function refitView(view: View, from: Fit, to: Fit): View {
  const baseX = (from.width / 2 - view.tx) / view.scale;
  const baseY = (from.height / 2 - view.ty) / view.scale;
  const worldX = from.cx + (baseX - from.width / 2) / from.k;
  const worldY = from.cy + (baseY - from.height / 2) / from.k;
  const at = project(to, worldX, worldY);
  const { tx, ty } = clampPan(to.width / 2 - at.x * view.scale, to.height / 2 - at.y * view.scale, view.scale, to.width, to.height);
  return { ...view, tx, ty };
}

/**
 * Bring a base-space point into view with the least pan, scale unchanged. A point already on screen returns the same
 * view (nothing moves, nothing re-renders); one off screen lands `margin` px inside the nearest edge on each axis
 * (the margin capped at half the container side), then the pan clamp applies.
 */
export function panIntoView(
  view: View,
  baseX: number,
  baseY: number,
  margin: number,
  width: number,
  height: number,
): View {
  const sx = baseX * view.scale + view.tx;
  const sy = baseY * view.scale + view.ty;
  if (sx >= 0 && sx <= width && sy >= 0 && sy <= height) return view;
  const shift = (at: number, side: number) => {
    const m = Math.min(margin, side / 2);
    if (at < m) return m - at;
    if (at > side - m) return side - m - at;
    return 0;
  };
  const { tx, ty } = clampPan(view.tx + shift(sx, width), view.ty + shift(sy, height), view.scale, width, height);
  return { ...view, tx, ty };
}

/** On-screen size in px for an icon with the given base size at this zoom. */
export function iconScreenSize(baseSize: number, scale: number): number {
  return baseSize * Math.pow(scale, ICON_ZOOM_EXPONENT);
}

/**
 * Size to emit inside the scaled `<g>` so the result measures `iconScreenSize`
 * px on screen.
 */
export function iconLocalSize(baseSize: number, scale: number): number {
  return iconScreenSize(baseSize, scale) / scale;
}

/** Length inside the scaled `<g>` that renders as exactly `px` screen pixels. */
export function screenToLocal(px: number, scale: number): number {
  return px / scale;
}
