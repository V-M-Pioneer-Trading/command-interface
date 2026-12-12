import { useShipsQuery, useShipTaskReads } from "../../hooks/queries";
import { sectionHref } from "../../routing/route";
import { formatEventTime } from "../../utils/eventLog";
import { QueryState } from "../common/QueryState";
import { KindDot } from "../fleet/KindDot";
import { countOf, workKindLabel } from "../fleet/fleetView";
import { WORTH_A_LOOK_ROWS, activityView, type LookReason } from "./activityView";
import { whyNotPickable, type Pickable, type RowTarget } from "./pickTargets";
import "./ActivityTab.css";

function reasonText(reason: LookReason): string {
  switch (reason.kind) {
    case "failures":
      return `Failed ${String(reason.count)}× in a row`;
    case "no-task":
      return "No task";
    case "in-transit":
      return `In transit since ${formatEventTime(reason.since)}`;
  }
}

/**
 * The Activity tab: the fleet's work as bars and counts (the Fleet section's own numbers and colours), and the ships
 * worth a look. Reads the ships and every ship's task, with the keys the Fleet section uses. A row picks its ship on the
 * map (`onPick`, the same rule as a row of the Ships tab); a ship that is not in the system the map shows is a disabled row.
 */
export function ActivityTab({ pickable, onPick }: { pickable: Pickable; onPick: (target: RowTarget) => void }) {
  const shipsQuery = useShipsQuery();
  const tasks = useShipTaskReads(shipsQuery.data);

  return (
    <QueryState query={shipsQuery} empty="Sign in to see the fleet.">
      {(ships) => {
        if (ships.length === 0) return <p className="lcars-query-state lcars-query-state--muted">No ships</p>;
        const view = activityView(ships, tasks);
        const unanswered = countOf(view.kinds, "unknown");
        return (
          <div className="lcars-overview-activity">
            <section className="lcars-overview-activity__mix" aria-label="What the fleet is doing">
              <div className="lcars-overview-activity__bar" aria-hidden="true">
                {view.kinds.map((k) => (
                  <span
                    key={k.value}
                    className={`lcars-overview-activity__seg lcars-overview-activity__seg--${k.value}`}
                    style={{ flex: `${String(k.count)} 0 0` }}
                  />
                ))}
              </div>
              <ul className="lcars-overview-activity__legend">
                {view.kinds.map((k) => (
                  <li key={k.value} className="lcars-overview-activity__legend-item">
                    <span className="lcars-overview-activity__count">{k.count}</span>
                    <span>
                      <KindDot kind={k.value} />
                      {workKindLabel(k.value)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="lcars-overview-activity__look" aria-label="Ships worth a look">
              <h3 className="lcars-overview-activity__heading">
                Ships worth a look
                <span className="lcars-overview-activity__of">
                  {` ${String(view.qualifying)} of ${String(view.total)}`}
                  {view.qualifying > WORTH_A_LOOK_ROWS ? ` · first ${String(WORTH_A_LOOK_ROWS)} shown` : ""}
                </span>
              </h3>
              {view.rows.length === 0 ? (
                <p className="lcars-query-state lcars-query-state--muted">
                  No ship stands out
                  {unanswered > 0 ? `; ${String(unanswered)} task read${unanswered === 1 ? " has" : "s have"} not answered` : ""}
                </p>
              ) : (
                <ul className="lcars-overview-activity__rows">
                  {view.rows.map((row) => {
                    const target: RowTarget = { kind: "ship", symbol: row.symbol };
                    const why = whyNotPickable(target, pickable);
                    return (
                      <li key={row.symbol}>
                        <button
                          type="button"
                          className={`lcars-overview-activity__row lcars-overview-activity__row--${row.reason.kind}`}
                          disabled={why !== null}
                          title={why ?? undefined}
                          onClick={() => { onPick(target); }}
                        >
                          <span className="lcars-overview-activity__ship">{row.symbol}</span>
                          <span className="lcars-overview-activity__reason">{reasonText(row.reason)}</span>
                          <span className="lcars-overview-activity__where">{row.where}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <a className="lcars-overview-activity__all" href={sectionHref("fleet")}>
                Open the full fleet list ›
              </a>
            </section>
          </div>
        );
      }}
    </QueryState>
  );
}
