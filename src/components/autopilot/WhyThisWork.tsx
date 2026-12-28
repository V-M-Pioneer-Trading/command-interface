import { useMutation } from "@tanstack/react-query";
import { automationService } from "../../api/automationService";
import { nonEmpty } from "../../utils/nonEmpty";
import { PillButton } from "../common/PillButton";
import { EvaluationWords } from "../fleet/EvaluationWords";

/** One evaluation read per press, nothing before it. A mutation, so no answer is cached or comes back old. */
function Why({ symbol }: { symbol: string }) {
  const evaluation = useMutation({ mutationFn: () => automationService.getEvaluation([symbol]), retry: false });
  const answer = evaluation.data?.find((e) => e.shipSymbol === symbol);
  return (
    <div className="lcars-autopilot-status__why">
      <PillButton
        accent="tan"
        disabled={evaluation.isPending}
        title={evaluation.isPending ? "Evaluating" : undefined}
        onClick={() => { evaluation.mutate(); }}
      >
        Why this and not something else?
      </PillButton>
      {evaluation.isError && <p role="alert">{nonEmpty(evaluation.error.message) ?? "Evaluation failed"}</p>}
      {answer && (
        <div className="lcars-autopilot-status__evaluation">
          <EvaluationWords evaluation={answer} />
        </div>
      )}
    </div>
  );
}

/** "Why this and not something else?" for one ship. Keyed by the ship: an answer is never shown for another. */
export function WhyThisWork({ symbol }: { symbol: string }) {
  return <Why key={symbol} symbol={symbol} />;
}
