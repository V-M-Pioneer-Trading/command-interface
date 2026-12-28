import { useMemo, useState, type MouseEvent } from "react";
import type { MetricsRollup } from "../../api/automationService";
import { formatTime, timeLabels } from "./timeLabels";
import "./CreditsPerHourChart.css";

/** About the size it is drawn at (the CSS width of `.lcars-credits-chart`), so the text is not shrunk. */
const VIEW_WIDTH = 360;
const VIEW_HEIGHT = 88;
const PADDING = { top: 16, right: 20, bottom: 18, left: 40 };

function formatCredits(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return Math.round(value).toString();
}

/**
 * Single-series line chart (meta#17) — no legend needed (one series; the
 * panel title already names it). 2px line, end-dot with a surface-color ring,
 * hairline recessive gridlines, a crosshair+tooltip that snaps to the nearest
 * rollup. The svg is an image named by its range and latest value; the time
 * axis prints at most six labels (`timeLabels`). Beside the svg (not inside
 * it) a closed `<details>` "Values per sample" holds a table of every sample,
 * oldest first, so the values are not hover-only.
 */
export function CreditsPerHourChart({ rollups }: { rollups: MetricsRollup[] | undefined }) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  // Rollups arrive newest-first from the API; the chart reads left-to-right
  // chronologically.
  const chronological = useMemo(() => [...(rollups ?? [])].reverse(), [rollups]);

  const plot = useMemo(() => {
    const drawWidth = VIEW_WIDTH - PADDING.left - PADDING.right;
    const drawHeight = VIEW_HEIGHT - PADDING.top - PADDING.bottom;
    if (chronological.length === 0) return null;

    const values = chronological.map((r) => r.creditsPerHour);
    const maxValue = Math.max(...values, 0);
    const minValue = Math.min(...values, 0);
    const span = maxValue - minValue || 1;

    const points = chronological.map((r, i) => ({
      x:
        PADDING.left +
        (chronological.length === 1 ? drawWidth / 2 : (i / (chronological.length - 1)) * drawWidth),
      y: PADDING.top + drawHeight - ((r.creditsPerHour - minValue) / span) * drawHeight,
      rollup: r,
    }));

    const zeroY = PADDING.top + drawHeight - ((0 - minValue) / span) * drawHeight;

    return { points, maxValue, minValue, zeroY, drawWidth, drawHeight };
  }, [chronological]);

  // `plot` is null exactly when there are no rollups.
  if (!plot) {
    return <div className="lcars-credits-chart__empty">No rollups yet</div>;
  }

  const linePath = plot.points.map((p, i) => `${i === 0 ? "M" : "L"}${String(p.x)},${String(p.y)}`).join(" ");
  const lastPoint = plot.points.at(-1);
  const ticks = timeLabels(chronological).flatMap((l) => {
    const point = plot.points[l.index];
    return point ? [{ x: point.x, text: l.text }] : [];
  });
  const first = chronological[0];
  const last = chronological.at(-1);
  const summary =
    first && last
      ? `Credits per hour from ${formatTime(first.windowEnd)} to ${formatTime(last.windowEnd)}, latest ${formatCredits(last.creditsPerHour)}`
      : "Credits per hour";
  const hovered = hoverIndex !== null ? plot.points[hoverIndex] : null;

  const handleMove = (e: MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * VIEW_WIDTH;
    let nearest = 0;
    let nearestDist = Infinity;
    plot.points.forEach((p, i) => {
      const dist = Math.abs(p.x - px);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = i;
      }
    });
    setHoverIndex(nearest);
  };

  return (
    <div className="lcars-credits-chart">
      <svg
        viewBox={`0 0 ${String(VIEW_WIDTH)} ${String(VIEW_HEIGHT)}`}
        className="lcars-credits-chart__svg"
        role="img"
        aria-label={summary}
        onMouseMove={handleMove}
        onMouseLeave={() => { setHoverIndex(null); }}
      >
        {/* Recessive gridlines at max/zero/min */}
        <line x1={PADDING.left} x2={VIEW_WIDTH - PADDING.right} y1={PADDING.top} y2={PADDING.top} className="lcars-credits-chart__gridline" />
        <line x1={PADDING.left} x2={VIEW_WIDTH - PADDING.right} y1={plot.zeroY} y2={plot.zeroY} className="lcars-credits-chart__gridline" />
        <line
          x1={PADDING.left}
          x2={VIEW_WIDTH - PADDING.right}
          y1={PADDING.top + plot.drawHeight}
          y2={PADDING.top + plot.drawHeight}
          className="lcars-credits-chart__gridline"
        />
        <text x={4} y={PADDING.top + 4} className="lcars-credits-chart__axis-label">
          {formatCredits(plot.maxValue)}
        </text>
        <text x={4} y={PADDING.top + plot.drawHeight + 4} className="lcars-credits-chart__axis-label">
          {formatCredits(plot.minValue)}
        </text>

        {ticks.map((t) => (
          <text key={t.text} x={t.x} y={VIEW_HEIGHT - 4} textAnchor="middle" className="lcars-credits-chart__axis-label">
            {t.text}
          </text>
        ))}

        <path d={linePath} className="lcars-credits-chart__line" fill="none" />

        {/* End-dot with surface-color ring, direct-labeled with its value */}
        {lastPoint && (
          <>
            <circle
              cx={lastPoint.x}
              cy={lastPoint.y}
              r={5}
              className="lcars-credits-chart__end-dot"
            />
            <text
              x={lastPoint.x - 4}
              y={lastPoint.y - 10}
              textAnchor="end"
              className="lcars-credits-chart__end-label"
            >
              {formatCredits(lastPoint.rollup.creditsPerHour)}
            </text>
          </>
        )}

        {hovered && (
          <line
            x1={hovered.x}
            x2={hovered.x}
            y1={PADDING.top}
            y2={PADDING.top + plot.drawHeight}
            className="lcars-credits-chart__crosshair"
          />
        )}
        {hovered && <circle cx={hovered.x} cy={hovered.y} r={5} className="lcars-credits-chart__hover-dot" />}
      </svg>
      <details className="lcars-credits-chart__values">
        <summary>Values per sample</summary>
        <table>
          <caption>Credits per hour</caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Credits per hour</th>
            </tr>
          </thead>
          <tbody>
            {chronological.map((r) => (
              <tr key={r.windowEnd}>
                <td>{formatTime(r.windowEnd)}</td>
                <td>{formatCredits(r.creditsPerHour)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      {hovered && (
        <div className="lcars-credits-chart__tooltip" style={{ left: `${String((hovered.x / VIEW_WIDTH) * 100)}%` }}>
          <strong>{formatCredits(hovered.rollup.creditsPerHour)}/hr</strong>
          <span>{formatTime(hovered.rollup.windowEnd)}</span>
        </div>
      )}
    </div>
  );
}
