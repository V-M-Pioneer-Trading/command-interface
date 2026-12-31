import type { ReactNode } from "react";
import type { HelmRow } from "./helmRows";
import "./ShipSection.css";

/**
 * The destination rows of a system: symbol (without the system `prefix`), type, Market and Shipyard marks and a
 * trailing text. The Fly tool and the Fleet's set-course dialog render the same list. A `here` row cannot be chosen.
 * The default trailing text is HERE or the distance; a caller without distances passes its own.
 */
export function DestinationList({
  rows,
  prefix,
  chosen,
  onChoose,
  trailing = defaultTrailing,
  marks,
}: {
  /** The construction marks of the rows' waypoints (meta#521). */
  marks?: ReadonlyMap<string, string>;
  rows: readonly HelmRow[];
  prefix: string;
  chosen: string | null;
  onChoose: (symbol: string) => void;
  trailing?: (row: HelmRow) => ReactNode;
}) {
  return (
    <ul className="lcars-ship__helm-list">
      {rows.map((row) => (
        <li key={row.symbol}>
          <button
            type="button"
            className={`lcars-ship__dest${row.symbol === chosen ? " is-chosen" : ""}`}
            aria-pressed={row.symbol === chosen}
            disabled={row.here}
            title={row.here ? "The ship is here" : undefined}
            onClick={() => { onChoose(row.symbol); }}
          >
            <span className="lcars-ship__dest-name">
              {row.symbol.startsWith(prefix) ? row.symbol.slice(prefix.length) : row.symbol}
            </span>
            <span className="lcars-ship__dest-type">{row.type.replaceAll("_", " ")}</span>
            {row.market && <span className="lcars-ship__mark">Market</span>}
            {row.shipyard && <span className="lcars-ship__mark">Shipyard</span>}
            {marks?.has(row.symbol) === true && <span className="lcars-ship__mark lcars-system__construction">{marks.get(row.symbol)}</span>}
            {trailing(row)}
          </button>
        </li>
      ))}
    </ul>
  );
}

const defaultTrailing = (row: HelmRow) => (
  <span className="lcars-ship__dest-dist">{row.here ? "HERE" : row.distance === null ? "—" : `${String(row.distance)} units`}</span>
);
