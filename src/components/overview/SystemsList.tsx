import type { SystemRow } from "./systemRows";
import "../system/SystemPanels.css";

/**
 * The galaxy level's Systems tab: one row per known system, in symbol order (`systemRows`). A charted system opens on
 * the map with one click; a system that is not charted is disabled and says why, in text (not only in `title`), and shows
 * no ships. The note "position not read yet" is shown too and does not stop a charted system from opening.
 */
export function SystemsList({ rows, onOpen }: { rows: readonly SystemRow[]; onOpen: (symbol: string) => void }) {
  if (rows.length === 0) return <p className="lcars-query-state lcars-query-state--muted">No systems known yet</p>;
  return (
    <ul className="lcars-system__rows">
      {rows.map((row) => (
        <li key={row.symbol}>
          <button
            type="button"
            className={`lcars-system__row lcars-system__row--${row.home ? "home" : "plain"}`}
            disabled={!row.openable}
            title={row.note ?? undefined}
            onClick={() => { onOpen(row.symbol); }}
          >
            <span className="lcars-system__row-name">
              {row.symbol}
              {row.home ? " · home" : ""}
            </span>
            {" "}
            <span className="lcars-system__row-right">{row.openable ? (row.ships === 0 ? "No ships" : `${String(row.ships)} ship${row.ships === 1 ? "" : "s"}`) : ""}</span>
            {" "}
            {row.note !== null && <span className="lcars-system__row-sub">{row.note}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
