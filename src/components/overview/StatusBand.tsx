import { NO_ANSWER, useAutopilotFacts, useAutopilotView } from "../autopilot/useAutopilotFacts";
import "./StatusBand.css";

/**
 * The three cells over the map. Every value comes from the hooks the autopilot menu reads (`useAutopilotFacts`,
 * `useAutopilotView`), so the band and the menu cannot show two numbers for one moment; a read that has not answered
 * is a dash, never 0.
 */
export function StatusBand() {
  const { creditsPerHour, windowAverage, rollupCount, openProblems } = useAutopilotFacts();
  const view = useAutopilotView();

  const answered = openProblems !== NO_ANSWER;
  const noProblems = openProblems === "0";
  // Red means a problem, not "no answer": an unanswered digest is grey.
  const problemsTone = !answered ? "grey" : noProblems ? "calm" : "problems";

  return (
    <div className="lcars-overview-band" role="group" aria-label="Status">
      <div className="lcars-overview-band__cell lcars-overview-band__cell--earnings">
        <span className="lcars-overview-band__value">{creditsPerHour}</span>
        <span className="lcars-overview-band__text">
          <span>Credits per hour · latest rollup</span>
          <span className="lcars-overview-band__sub">
            {rollupCount === null
              ? "Average —"
              : `Average of ${String(rollupCount)} rollup${rollupCount === 1 ? "" : "s"}: ${windowAverage}`}
          </span>
        </span>
      </div>
      <div
        className={`lcars-overview-band__cell lcars-overview-band__cell--${problemsTone}`}
      >
        <span className="lcars-overview-band__value">{openProblems}</span>
        <span className="lcars-overview-band__text">
          <span>Open problems</span>
          <span className="lcars-overview-band__sub">
            {!answered ? "Not answered" : noProblems ? "None in the digest" : "Listed on the Problems tab"}
          </span>
        </span>
      </div>
      <div className={`lcars-overview-band__cell lcars-overview-band__cell--${view.tone}`}>
        <span className="lcars-overview-band__dot" aria-hidden="true" />
        <span className="lcars-overview-band__text">
          <span className="lcars-overview-band__state">{view.headline}</span>
          <span className="lcars-overview-band__sub">{view.line}</span>
        </span>
      </div>
    </div>
  );
}
