import { useEffect, useId, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { automationService, type PinKind, type ShipEvaluation } from "../../api/automationService";
import { formatNumber } from "../../utils/formatNumber";
import { nonEmpty } from "../../utils/nonEmpty";
import { workKindLabel } from "./fleetView";
import { MAX_EVALUATED, PIN_KINDS } from "./replanRules";
import "../autopilot/ArmDialog.css";
import "./CourseDialog.css";

const LEAVE = "leave";

const STATUS_WORDS: Record<Exclude<ShipEvaluation["status"], "evaluated">, string> = {
  manual: "In manual control, not evaluated",
  "unknown-ship": "Not in the stored copy",
  "system-not-charted": "No map of this system yet",
};

const perHour = (n: number) => `${formatNumber(n)} credits/h`;

function EvaluationRow({ e }: { e: ShipEvaluation }) {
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
    <li className="lcars-replan__row" data-ship={e.shipSymbol}>
      <b>{e.shipSymbol}</b>
      {body}
      {e.unable.map((u) => (
        <span key={u.kind}>
          {e.pinnedKind === u.kind ? `Pinned to ${workKindLabel(u.kind).toLowerCase()}, ${u.reason}` : `${workKindLabel(u.kind)}: ${u.reason}`}
        </span>
      ))}
    </li>
  );
}

/**
 * The Fleet's replan dialog (meta#192). `symbols` are the ticked autopilot ships, frozen by the caller when the operator
 * pressed "Replan these…"; `pinned` is the live set of those with a pin. Step 1 Evaluate: ONE read, only on its press,
 * changes nothing. Step 2 Move to: pins them to a kind of work or releases them; nothing is sent before Apply.
 */
export function ReplanDialog({
  symbols,
  pinned,
  blockedReason,
  onApply,
  onClose,
}: {
  symbols: readonly string[];
  pinned: ReadonlySet<string>;
  /** Why Apply is disabled (no scope, a batch running), or undefined. */
  blockedReason: string | undefined;
  onApply: (kind: PinKind | null, symbols: string[]) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [choice, setChoice] = useState<PinKind | typeof LEAVE | null>(null);
  const evaluation = useMutation({
    mutationFn: () => automationService.getEvaluation(symbols),
    retry: false,
  });

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const closeDialog = () => { ref.current?.close(); };

  const releasing = symbols.filter((s) => pinned.has(s));
  const sent = choice === LEAVE ? releasing : symbols;
  // Evaluate is a public read (meta#199): a visitor runs it too; only Apply is a control.
  const evaluateReason =
    symbols.length > MAX_EVALUATED
      ? `At most ${String(MAX_EVALUATED)} ships can be evaluated at once`
      : evaluation.isPending
        ? "Evaluating"
        : undefined;
  const applyReason =
    blockedReason ?? (choice === null ? "Choose where to move" : sent.length === 0 ? "No ship has a pin to release" : undefined);

  return (
    <dialog
      ref={ref}
      className="lcars-arm-dialog lcars-course-dialog lcars-replan"
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        closeDialog();
      }}
    >
      <h2 id={titleId} className="lcars-arm-dialog__title">Replan {symbols.length} ships</h2>
      <p className="lcars-course-dialog__ships">Ships: {symbols.join(", ")}</p>

      <section aria-label="Evaluate these ships">
        <h3 className="lcars-replan__step">1 · Evaluate these ships</h3>
        <p className="lcars-course-dialog__hint">Shows what each kind of work would earn. Changes nothing.</p>
        <button
          type="button"
          className="lcars-arm-dialog__cancel"
          disabled={evaluateReason !== undefined}
          title={evaluateReason}
          onClick={() => { evaluation.mutate(); }}
        >
          Evaluate
        </button>
        {evaluation.isError && <p role="alert">{nonEmpty(evaluation.error.message) ?? "Evaluation failed"}</p>}
        {evaluation.data && (
          <ul className="lcars-replan__rows" aria-label="Evaluation">
            {evaluation.data.map((e) => <EvaluationRow key={e.shipSymbol} e={e} />)}
          </ul>
        )}
      </section>

      <fieldset className="lcars-arm-dialog__modes">
        <legend className="lcars-arm-dialog__legend">2 · Move to</legend>
        {PIN_KINDS.map((kind) => (
          <label key={kind} className="lcars-arm-dialog__choice">
            <input type="radio" name="replan-kind" checked={choice === kind} onChange={() => { setChoice(kind); }} />
            <span>{workKindLabel(kind)}</span>
          </label>
        ))}
        <label className="lcars-arm-dialog__choice">
          <input type="radio" name="replan-kind" checked={choice === LEAVE} onChange={() => { setChoice(LEAVE); }} />
          <span>Leave it to the autopilot</span>
        </label>
      </fieldset>
      <p className="lcars-course-dialog__hint">A ship keeps its task under way; the pick applies from its next one.</p>

      <div className="lcars-arm-dialog__actions">
        <button type="button" className="lcars-arm-dialog__cancel" onClick={closeDialog}>Cancel</button>
        <button
          type="button"
          className="lcars-arm-dialog__confirm"
          disabled={applyReason !== undefined}
          title={applyReason}
          onClick={() => {
            if (choice === null || sent.length === 0) return;
            onApply(choice === LEAVE ? null : choice, [...sent]);
            closeDialog();
          }}
        >
          Apply ({sent.length})
        </button>
      </div>
    </dialog>
  );
}
