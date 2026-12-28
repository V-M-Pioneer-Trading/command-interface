import type { Gauge } from "./fleetView";

/** A fuel or cargo bar with its percent, "—" without a capacity. The row and the ship card draw the same. */
export function GaugeCell({ gauge, name }: { gauge: Gauge; name: "fuel" | "cargo" }) {
  if (gauge.fraction === null) return <span className="lcars-fleet__none" data-gauge={name}>—</span>;
  const percent = Math.round(gauge.fraction * 100);
  return (
    <span className="lcars-fleet__gauge" data-gauge={name} title={`${String(gauge.current)}/${String(gauge.capacity)}`}>
      <span className="lcars-fleet__track" aria-hidden="true">
        <span className={`lcars-fleet__fill lcars-fleet__fill--${name}`} style={{ width: `${String(percent)}%` }} />
      </span>
      <span className="lcars-fleet__percent">{percent}%</span>
    </span>
  );
}
