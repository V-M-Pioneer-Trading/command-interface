import type { ShipEvaluation } from "../../api/automationService";
import { formatNumber } from "../../utils/formatNumber";
import { pinWords, workKindLabel } from "./fleetView";

const STATUS_WORDS: Record<Exclude<ShipEvaluation["status"], "evaluated">, string> = {
  manual: "In manual control, not evaluated",
  "unknown-ship": "Not in the stored copy",
  "system-not-charted": "No map of this system yet",
};

const perHour = (n: number) => `${formatNumber(n)} credits/h`;

/**
 * One ship's evaluation in words: what it does now, the best work, whether that would earn more, the close ones and what
 * the ship cannot do. A fragment of spans: the caller lays them out (the Replan dialog's row, the Status tab's card).
 */
export function EvaluationWords({ evaluation: e }: { evaluation: ShipEvaluation }) {
  const best = e.options[0];
  const body =
    e.status !== "evaluated" ? (
      <span>{STATUS_WORDS[e.status]}</span>
    ) : (
      <>
        <span>
          Now:{" "}
          {e.current === null
            ? "idle pool"
            : `${workKindLabel(e.current.kind)}, ${e.current.creditsPerHour === null ? "not scored" : perHour(e.current.creditsPerHour)}`}
        </span>
        {best === undefined ? (
          <span>Best: nothing worthwhile</span>
        ) : (
          <>
            <span>Best: {workKindLabel(best.kind)} {best.target}, {perHour(best.creditsPerHour)}</span>
            {e.current?.creditsPerHour != null && (
              <span>{e.current.creditsPerHour >= best.creditsPerHour ? "Already on the best work" : "Would earn more"}</span>
            )}
            {e.options.length > 1 && (
              <span>
                Close: {e.options.slice(1).map((o) => `${workKindLabel(o.kind)} ${perHour(o.creditsPerHour)} (${formatNumber(o.differencePercent)}% less)`).join("; ")}
              </span>
            )}
          </>
        )}
      </>
    );
  return (
    <>
      {body}
      {e.unable.map((u) => (
        <span key={u.kind}>
          {e.pinnedKind === u.kind ? pinWords(u.kind, false, [u]) : `${workKindLabel(u.kind)}: ${u.reason}`}
        </span>
      ))}
    </>
  );
}
