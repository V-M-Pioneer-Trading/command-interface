import type { ReactNode } from "react";
import { NO_ANSWER, averageWords, useAutopilotFacts } from "../autopilot/useAutopilotFacts";
import { noneOpenWords } from "../autopilot/openProblems";
import { PillButton } from "../common/PillButton";
import "./MapStrip.css";

/** What the strip says about the shown system; `ships` only once the ships read answered. */
export interface SystemCounts {
  waypoints: number;
  markets: number;
  shipyards: number;
  ships: number | undefined;
}

/** What the strip says on the galaxy level: how many systems are known, and in how many the operator has ships (each `undefined` until its read answered). */
export interface GalaxyCounts {
  systems: number | undefined;
  withShips: number | undefined;
}

/**
 * The strip over the map. Left: inside a system "‹ Back to galaxy" (`onBack`; on the galaxy level there is no button),
 * then the system (its symbol: no system names are known) and its counts, or on the galaxy level the title "Galaxy" and its counts. Right: credits per
 * hour with the average, and the open problems, then, while nothing is picked, the button that folds the right panel away. The numbers come from
 * `useAutopilotFacts`, the autopilot menu's own hook, so the two cannot disagree; a read that has not answered is a
 * dash, never 0.
 */
export function MapStrip({
  symbol,
  counts,
  galaxy = null,
  onBack = null,
  panelHidden,
  canHide = true,
  onTogglePanel,
  construction = null,
}: {
  /** The Construction block (meta#590), in a system with a project. */
  construction?: ReactNode;
  symbol: string | null;
  counts: SystemCounts | null;
  galaxy?: GalaxyCounts | null;
  onBack?: (() => void) | null;
  panelHidden: boolean;
  /** False while something is picked on the map: the button is not there. */
  canHide?: boolean;
  onTogglePanel: () => void;
}) {
  const facts = useAutopilotFacts();
  const { creditsPerHour, openProblems, acknowledgedProblems, note } = facts;

  const answered = openProblems !== NO_ANSWER;
  // Red means a problem, not "no answer": an unanswered digest is grey.
  const problemsTone = !answered ? "grey" : openProblems === "0" ? "calm" : "problems";

  return (
    <header className="lcars-overview-strip">
      {onBack !== null && (
        <PillButton accent="blue" onClick={onBack}>
          ‹ Back to galaxy
        </PillButton>
      )}
      <h2 className="lcars-overview-strip__title">{galaxy ? "Galaxy" : (symbol ?? "Overview")}</h2>
      {galaxy && (
        <>
          {galaxy.systems !== undefined && <span className="lcars-overview-strip__count">Systems known <b>{galaxy.systems}</b></span>}
          {galaxy.withShips !== undefined && <span className="lcars-overview-strip__count">Ships in <b>{galaxy.withShips}</b></span>}
        </>
      )}
      {counts && (
        <>
          <span className="lcars-overview-strip__count">Waypoints <b>{counts.waypoints}</b></span>
          <span className="lcars-overview-strip__count">Markets <b>{counts.markets}</b></span>
          <span className="lcars-overview-strip__count">Shipyards <b>{counts.shipyards}</b></span>
          {counts.ships !== undefined && <span className="lcars-overview-strip__count">Ships <b>{counts.ships}</b></span>}
        </>
      )}
      {construction}
      <div className="lcars-overview-strip__right" role="group" aria-label="Status">
        <div className="lcars-overview-strip__cell lcars-overview-strip__cell--earnings">
          <span className="lcars-overview-strip__value">{creditsPerHour}</span>
          <span className="lcars-overview-strip__text">
            <span>Credits per hour</span>
            <span className="lcars-overview-strip__sub">
              {averageWords(facts)}
              {note !== null && ` · ${note}`}
            </span>
          </span>
        </div>
        <div className={`lcars-overview-strip__cell lcars-overview-strip__cell--${problemsTone}`}>
          <span className="lcars-overview-strip__value">{openProblems}</span>
          <span className="lcars-overview-strip__text">
            <span>Open problems</span>
            <span className="lcars-overview-strip__sub">
              {!answered ? "Not answered" : openProblems !== "0" ? "Listed on the Problems tab" : acknowledgedProblems > 0 ? noneOpenWords(acknowledgedProblems) : "None in the digest"}
            </span>
          </span>
        </div>
        {canHide && (
          <PillButton accent="tan" expanded={!panelHidden} onClick={onTogglePanel}>
            {panelHidden ? "Show panel" : "Hide panel"}
          </PillButton>
        )}
      </div>
    </header>
  );
}
