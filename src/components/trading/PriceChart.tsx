import { useElementSize } from "../../hooks/useElementSize";
import { formatTime } from "../autopilot/timeLabels";
import { formatNumber } from "../../utils/formatNumber";

/** Drawn at its real width, so the text is the same size on a phone; this one until measured. */
const DEFAULT_WIDTH = 360;
const HEIGHT = 140;
const PADDING = { top: 8, right: 46, bottom: 18, left: 46 };
/** Time labels under the axis; two on a narrow chart, so that they do not run into each other. */
const LABELS = 4;
const NARROW = 320;

export interface PriceLine {
  /** What the line is, said under the chart. */
  label: string;
  tone: "buy" | "sell";
  /** Where the price changed, oldest first; it holds until the next point. */
  points: readonly { at: string; value: number }[];
  /** The last time the current price was read: the line runs to there. */
  until?: string | undefined;
}

const dayWords = (ms: number) => new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" });

/**
 * Prices over time as steps (a point is where a price changed), on one scale fitted to the lines, not to zero, which
 * says its two ends (with `extremes`, the lines' own low and high); the time axis is spaced by time. Two lines shade the gap between them. `name` names the image.
 */
export function PriceChart({ lines, name, extremes = false }: {
  lines: readonly PriceLine[];
  name: string;
  /** Label the axis with the lines' own low and high instead of the scale's two ends. */
  extremes?: boolean;
}) {
  const { ref, size } = useElementSize();
  const width = size.width > 0 ? size.width : DEFAULT_WIDTH;
  const series = lines
    .filter((l) => l.points.length > 0)
    .map((l) => {
      const points = l.points.map((p) => ({ at: Date.parse(p.at), value: p.value }));
      const last = points[points.length - 1]?.at ?? 0;
      return { ...l, points, end: Math.max(last, l.until === undefined ? last : Date.parse(l.until)) };
    });
  if (series.length === 0) return <p className="lcars-trading__none">No price change stored yet</p>;

  const values = series.flatMap((s) => s.points.map((p) => p.value));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = Math.max(1, Math.round((high - low) * 0.15));
  const floor = Math.max(0, low - pad);
  const ceiling = high + pad;
  const from = Math.min(...series.map((s) => s.points[0]?.at ?? 0));
  const to = Math.max(...series.map((s) => s.end));
  const span = to - from;
  const x = (at: number) => PADDING.left + (span === 0 ? 1 : (at - from) / span) * (width - PADDING.left - PADDING.right);
  const y = (value: number) => PADDING.top + (1 - (value - floor) / (ceiling - floor)) * (HEIGHT - PADDING.top - PADDING.bottom);
  // One stored point has no time span: it is drawn as a flat line over the whole width.
  const startX = (at: number) => (span === 0 ? PADDING.left : x(at));

  const steps = (s: (typeof series)[number]) =>
    s.points
      .map((p, i) => (i === 0 ? `M${String(startX(p.at))},${String(y(p.value))}` : `H${String(x(p.at))}V${String(y(p.value))}`))
      .join("") + `H${String(x(s.end))}`;

  // The gap: between the two lines wherever both have a price.
  const [a, b] = series;
  let gap = "";
  if (a && b) {
    const start = Math.max(a.points[0]?.at ?? 0, b.points[0]?.at ?? 0);
    const stop = Math.min(a.end, b.end);
    const times = [start, ...[...a.points, ...b.points].map((p) => p.at).filter((t) => t > start && t < stop).sort((p, q) => p - q), stop];
    const valueAt = (s: typeof a, t: number) => s.points.reduce((v, p) => (p.at <= t ? p.value : v), s.points[0]?.value ?? 0);
    const trace = (s: typeof a) =>
      times.slice(0, -1).flatMap((t, i) => {
        const height = y(valueAt(s, t));
        return [`${String(startX(t))},${String(height)}`, `${String(x(times[i + 1] ?? stop))},${String(height)}`];
      });
    if (stop >= start) gap = [...trace(a), ...trace(b).reverse()].join(" ");
  }

  const clock = (ms: number) => formatTime(new Date(ms).toISOString());
  // A single stored point has no axis to tell the day from, so it says both.
  const timeText = (ms: number) => (span === 0 ? `${dayWords(ms)} ${clock(ms)}` : span > 36 * 3_600_000 ? dayWords(ms) : clock(ms));
  const marks = extremes ? [...new Set([high, low])] : [ceiling, floor];
  const labels = width < NARROW ? 2 : LABELS;
  const ticks = (span === 0 ? [to] : Array.from({ length: labels }, (_, i) => from + (span * i) / (labels - 1))).map((ms) => ({
    x: x(ms),
    text: timeText(ms),
  }));
  // Each text once; where it stands says where its anchor is.
  const shownTicks = ticks
    .map((t, i) => ({ ...t, anchor: ticks.length === 1 || i === ticks.length - 1 ? ("end" as const) : i === 0 ? ("start" as const) : ("middle" as const) }))
    .filter((t, i) => ticks.findIndex((other) => other.text === t.text) === i);
  // The current price at each line's end; kept apart when the two ends are close.
  const ends = series.map((s) => ({ tone: s.tone, value: s.points[s.points.length - 1]?.value ?? 0, x: x(s.end) })).sort((p, q) => q.value - p.value);
  const endY = ends.map((e) => y(e.value) + 4);
  if (endY.length === 2 && (endY[1] ?? 0) - (endY[0] ?? 0) < 11) endY[1] = (endY[0] ?? 0) + 11;

  return (
    <figure className="lcars-trading__chart">
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${String(width)} ${String(HEIGHT)}`}
          role="img"
          aria-label={`${name}: ${series.map((s) => `${s.label} now ${formatNumber(s.points[s.points.length - 1]?.value ?? 0)}`).join(", ")}; ${extremes ? `low ${formatNumber(low)}, high ${formatNumber(high)}` : `scale ${formatNumber(floor)} to ${formatNumber(ceiling)}`}`}
        >
          <line x1={PADDING.left} x2={PADDING.left} y1={PADDING.top} y2={HEIGHT - PADDING.bottom} className="lcars-trading__axis" />
          <line x1={PADDING.left} x2={width - PADDING.right} y1={HEIGHT - PADDING.bottom} y2={HEIGHT - PADDING.bottom} className="lcars-trading__axis" />
          {marks.map((value) => (
            <text key={value} x={PADDING.left - 4} y={extremes ? y(value) + 4 : value === ceiling ? PADDING.top + 8 : HEIGHT - PADDING.bottom} textAnchor="end">
              {formatNumber(value)}
            </text>
          ))}
          {gap !== "" && <polygon points={gap} className="lcars-trading__gap" />}
          {series.map((s) => (
            <path key={s.label} d={steps(s)} fill="none" className={`lcars-trading__line lcars-trading__line--${s.tone}`} />
          ))}
          {ends.map((e, i) => (
            <text key={e.tone} x={width - PADDING.right + 4} y={endY[i]} className={`lcars-trading__end lcars-trading__end--${e.tone}`}>
              {formatNumber(e.value)}
            </text>
          ))}
          {shownTicks.map((t) => (
            <text key={t.text} x={t.x} y={HEIGHT - 5} textAnchor={t.anchor}>
              {t.text}
            </text>
          ))}
        </svg>
      </div>
      <figcaption>
        {series.map((s) => (
          <span key={s.label} className={`lcars-trading__key lcars-trading__key--${s.tone}`}>{s.label}</span>
        ))}
      </figcaption>
    </figure>
  );
}
