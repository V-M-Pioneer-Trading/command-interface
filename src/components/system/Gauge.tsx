import "./SystemPanels.css";

/** A labelled meter ("Fuel 50/100"); nothing for a capacity of 0 (a probe has no tank) so there is no fraction to draw. */
export function Gauge({ label, current, capacity }: { label: string; current: number; capacity: number }) {
  const percent = capacity > 0 ? Math.round(Math.min(1, Math.max(0, current / capacity)) * 100) : null;
  return (
    <div className="lcars-system__gauge">
      <span className="lcars-system__gauge-label">{label}</span>
      {percent === null ? (
        <span className="lcars-system__gauge-value">—</span>
      ) : (
        <>
          <span className="lcars-system__gauge-track" aria-hidden="true">
            <span className="lcars-system__gauge-fill" style={{ width: `${String(percent)}%` }} />
          </span>
          <span className="lcars-system__gauge-value">
            {current}/{capacity}
          </span>
        </>
      )}
    </div>
  );
}
