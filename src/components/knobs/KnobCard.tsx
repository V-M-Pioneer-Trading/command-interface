import { useId, type FormEvent, type ReactNode } from "react";
import type { Knob } from "../../api/automationService";
import { PillButton } from "../common/PillButton";
import { draftNumber, stepKnob } from "./knobDraft";
import "./KnobCard.css";

/**
 * The picked knob: what it means, the editor, its values and Save. It holds no state; the tab holds the draft. It knows
 * only the knob: what the tab reads besides (a belief, the changes) goes into its slots.
 */
export function KnobCard({
  knob,
  text,
  open,
  assumption,
  reason,
  saving,
  onText,
  onSave,
  title,
  unit,
  lines,
  children,
}: {
  knob: Knob;
  /** What the editor shows: the draft, else the server value. */
  text: string;
  /** The draft differs from the server value. */
  open: boolean;
  /** The value of this knob is an assumption the planner may have replaced by a measured one. */
  assumption: boolean;
  /** Why this operator cannot write (signed out, no scope). */
  reason: string | undefined;
  saving: boolean;
  onText: (text: string) => void;
  onSave: (name: string, value: number) => void;
  /** A heading other than the knob's name, which then stands under it. */
  title?: string | undefined;
  /** The unit of the knob's value, when the card knows it. */
  unit?: string | undefined;
  /** Rows above the knob's own values, as `dt`/`dd` pairs. */
  lines?: ReactNode;
  /** Blocks under the editor. */
  children?: ReactNode;
}) {
  const whyId = useId();
  const value = draftNumber(text);
  const invalid = value === null || value < knob.min || value > knob.max;
  const range = `Must be a number between ${String(knob.min)} and ${String(knob.max)}`;
  // Every rendered-disabled control says why (design.md "Missing scope").
  const shut = reason ?? (saving ? "Saving…" : undefined);
  const saveReason = shut ?? (invalid ? range : !open ? "Nothing to save: the value is unchanged" : undefined);
  const atDefault = value === knob.default;
  const why =
    reason ??
    (invalid
      ? range
      : open
        ? "Not saved yet. The value stays here while you look at other knobs. Saving triggers a replan."
        : "Every saved change triggers a replan and is written to the log.");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saveReason === undefined && value !== null) onSave(knob.name, value);
  };

  const step = (direction: 1 | -1, symbol: string, name: string) => (
    <PillButton accent="tan" ariaLabel={name} disabled={shut !== undefined} title={shut} onClick={() => { onText(String(stepKnob(knob, text, direction))); }}>
      {symbol}
    </PillButton>
  );

  return (
    <section className="lcars-knob-card" aria-label="Knob">
      <h3 className="lcars-knob-card__name">{title ?? knob.name}</h3>
      {title !== undefined && <p className="lcars-knob-card__key">{knob.name}</p>}
      {knob.description && <p className="lcars-knob-card__description">{knob.description}</p>}
      <form className="lcars-knob-card__form" onSubmit={submit}>
        <div className="lcars-knob-card__editor">
          {step(-1, "−", "Decrease")}
          <input
            type="number"
            step="any"
            aria-label={`Value of ${knob.name}`}
            value={text}
            onChange={(e) => { onText(e.target.value); }}
            disabled={shut !== undefined}
            title={shut}
            className={`lcars-knob-card__input ${invalid ? "is-invalid" : ""}`}
          />
          {step(1, "+", "Increase")}
        </div>
        <dl className="lcars-knob-card__values">
          {lines}
          <dt>{assumption ? "Assumption" : "In use now"}</dt>
          <dd>{unit === undefined ? knob.value : `${String(knob.value)} ${unit}`}</dd>
          <dt>Default</dt>
          <dd>{knob.default}</dd>
          <dt>Allowed</dt>
          <dd>
            {knob.min} to {knob.max}
          </dd>
        </dl>
        <div className="lcars-knob-card__actions">
          <PillButton type="submit" accent="tan" disabled={saveReason !== undefined} title={saveReason} describedBy={whyId}>
            Save
          </PillButton>
          <PillButton
            accent="lavender"
            disabled={shut !== undefined || atDefault}
            title={shut ?? (atDefault ? "The value is already the default" : undefined)}
            onClick={() => { onText(String(knob.default)); }}
          >
            Back to {knob.default}
          </PillButton>
          {/* Save's and Revert's reason as words, not only a tooltip. Always there, so a screen reader hears it arrive. */}
          <span role="status" className="lcars-knob-card__saving">{saving ? "Saving…" : ""}</span>
        </div>
        <p id={whyId} className={`lcars-knob-card__why${!reason && invalid ? " is-invalid" : ""}`}>
          {why}
        </p>
      </form>
      {children}
    </section>
  );
}
