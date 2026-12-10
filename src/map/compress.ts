/**
 * How far the system's distances from the star are compressed: a point at distance `r` is drawn at
 * `rmax * (r / rmax) ^ COMPRESSION_EXPONENT`, where `rmax` is the farthest point's distance. A fixed constant of the
 * redesign spec ("System map"), not a setting: below 1 it pulls the far waypoints in, so a wide system fits one
 * screen with its inner waypoints still apart.
 */
export const COMPRESSION_EXPONENT = 0.45;

interface XY {
  x: number;
  y: number;
}

/**
 * Compresses the distances from the star at (0, 0), keeping every direction. Returns new points, in the input's
 * order, with every other field kept; the input is not changed. Independent of the order of the points (`rmax` is a
 * maximum). Nothing to compress (no points, or none away from the origin) and a point at the origin are returned as
 * they are, so the result is never NaN.
 */
export function compressRadial<P extends XY>(points: readonly P[]): P[] {
  let rmax = 0;
  for (const p of points) rmax = Math.max(rmax, Math.hypot(p.x, p.y));
  if (!(rmax > 0)) return points.map((p) => ({ ...p }));
  return points.map((p) => {
    const r = Math.hypot(p.x, p.y);
    if (r === 0) return { ...p };
    const k = (rmax * Math.pow(r / rmax, COMPRESSION_EXPONENT)) / r;
    return { ...p, x: p.x * k, y: p.y * k };
  });
}
