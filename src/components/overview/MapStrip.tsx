import { NO_ANSWER, useAutopilotFacts } from "../autopilot/useAutopilotFacts";
import { PillButton } from "../common/PillButton";
import "./MapStrip.css";

/** What the strip says about the shown system; `ships` only once the ships read answered. */
export interface SystemCounts {
  waypoints: number;
  markets: number;
  shipyards: number;
  ships: number | undefined;
}

/**
 * The strip over the map. Left: the system (its symbol: no system names are known) and its counts. Right: credits per
 * hour with the average, and the open problems, then the button that folds the right panel away. The numbers come from
 * `useAutopilotFacts`, the autopilot menu's own hook, so the two cannot disagree; a read that has not answered is a
 * dash, never 0.
 */
export function MapStrip({
  symbol,
  counts,
  panelHidden,
  onTogglePanel,
}: {
  symbol: string | null;
  counts: SystemCounts | null;
  panelHidden: boolean;
  onTogglePanel: () => void;
}) {
  const { creditsPerHour, windowAverage, rollupCount, openProblems } = useAutopilotFacts();

  const answered = openProblems !== NO_ANSWER;
  // Red means a problem, not "no answer": an unanswered digest is grey.
  const problemsTone = !answered ? "grey" : openProblems === "0" ? "calm" : "problems";

  return (
    <header className="lcars-overview-strip">
      <h2 className="lcars-overview-strip__title">{symbol ?? "Overview"}</h2>
      {counts && (
        <>
          <span className="lcars-overview-strip__count">Waypoints <b>{counts.waypoints}</b></span>
          <span className="lcars-overview-strip__count">Markets <b>{counts.markets}</b></span>
          <span className="lcars-overview-strip__count">Shipyards <b>{counts.shipyards}</b></span>
          {counts.ships !== undefined && <span className="lcars-overview-strip__count">Ships <b>{counts.ships}</b></span>}
        </>
      )}
      <div className="lcars-overview-strip__right" role="group" aria-label="Status">
        <div className="lcars-overview-strip__cell lcars-overview-strip__cell--earnings">
          <span className="lcars-overview-strip__value">{creditsPerHour}</span>
          <span className="lcars-overview-strip__text">
            <span>Credits per hour</span>
            <span className="lcars-overview-strip__sub">
              {rollupCount === null
                ? "Average —"
                : `Average of ${String(rollupCount)} rollup${rollupCount === 1 ? "" : "s"}: ${windowAverage}`}
            </span>
          </span>
        </div>
        <div className={`lcars-overview-strip__cell lcars-overview-strip__cell--${problemsTone}`}>
          <span className="lcars-overview-strip__value">{openProblems}</span>
          <span className="lcars-overview-strip__text">
            <span>Open problems</span>
            <span className="lcars-overview-strip__sub">
              {!answered ? "Not answered" : openProblems === "0" ? "None in the digest" : "Listed on the Problems tab"}
            </span>
          </span>
        </div>
        <PillButton accent="tan" expanded={!panelHidden} onClick={onTogglePanel}>
          {panelHidden ? "Show panel" : "Hide panel"}
        </PillButton>
      </div>
    </header>
  );
}
