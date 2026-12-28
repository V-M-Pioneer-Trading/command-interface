import { useEffect, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import type { EventLogEntry, Knob } from "../../api/automationService";
import type { Operator } from "../../context/OperatorContext";
import { PillButton } from "../common/PillButton";
import { knobChanges, type KnobChange } from "./knobChanges";
import "./KnobHistory.css";

/** How long every Revert stays shut after the newest entry changes. */
const JUST_CHANGED_MS = 1000;

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** Who made a change, never the raw id. "You" is the session's own user only. */
function whoOf({ actor, clamped }: KnobChange, userId: string | undefined): string {
  if (clamped) return "Deploy";
  if (actor === undefined) return "Unknown";
  if (actor === userId) return "You";
  if (actor.startsWith("user_")) return "Operator";
  return actor.startsWith("mch_") ? "Supervisor" : "Unknown";
}

interface Props {
  knob: Knob;
  userId: Operator["userId"];
  /** Why this operator cannot write (signed out, no scope): the reason Save carries. */
  reason: string | undefined;
  saving: boolean;
  onRevert: (name: string, value: number) => void;
}

/**
 * A new entry lands where the last pressed one was, and its Revert would send the undone value back: so every Revert
 * stays shut for a moment after the newest entry changes.
 */
function ChangeList({ changes, knob, userId, reason, saving, onRevert }: Props & { changes: KnobChange[] }) {
  const top = changes[0]?.id;
  const [newest, setNewest] = useState({ top, held: false });
  // Adjusted while rendering, so no frame shows the new entry enabled.
  if (newest.top !== top) setNewest({ top, held: true });
  const held = newest.held || newest.top !== top;

  useEffect(() => {
    if (!newest.held) return undefined;
    const timer = setTimeout(() => { setNewest((n) => ({ ...n, held: false })); }, JUST_CHANGED_MS);
    return () => { clearTimeout(timer); };
  }, [newest]);

  const shut = reason ?? (saving ? "Saving…" : held ? "The list just changed" : undefined);
  const why = ({ from }: KnobChange) =>
    shut ??
    (from < knob.min || from > knob.max
      ? `${String(from)} is outside the allowed range`
      : from === knob.value
        ? "The knob already has this value"
        : undefined);

  return (
    <ul className="lcars-knob-changes__list" aria-label="Changes of this knob">
      {changes.map((change) => {
        const blocked = why(change);
        return (
          <li key={change.id} className="lcars-knob-changes__entry">
            <span className="lcars-knob-changes__who">
              {whoOf(change, userId)} · {when(change.at)}
            </span>
            <span className="lcars-knob-changes__values">
              {change.from} → {change.to}
            </span>
            <PillButton accent="lavender" disabled={blocked !== undefined} title={blocked} onClick={() => { onRevert(knob.name, change.from); }}>
              Revert to {change.from}
            </PillButton>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The picked knob's changes from the event read, newest first, and who changed it last. No change known, or the read
 * still pending: nothing is drawn. A failed read says so, so it does not pose as "never changed".
 */
export function KnobHistory({ events, ...props }: Props & { events: Pick<UseQueryResult<EventLogEntry[]>, "status" | "data"> }) {
  const { knob, userId } = props;
  const changes = events.status === "success" ? knobChanges(events.data ?? [], knob.name) : [];
  const failed = events.status === "error";
  if (!failed && changes.length === 0) return null;
  const last = changes[0];
  return (
    <>
      {/* Only when it matches the value shown: the two reads are polled apart. */}
      {last?.to === knob.value && (
        <p className="lcars-knob-changes__last">
          Last changed by {whoOf(last, userId)} · {when(last.at)}
        </p>
      )}
      <div className="lcars-knob-changes">
        <h4 className="lcars-knob-changes__heading">Changes of this knob</h4>
        {failed ? <p className="lcars-knob-changes__last">Changes could not be read</p> : <ChangeList changes={changes} {...props} />}
      </div>
    </>
  );
}
