import type { EventLogEntry } from "../../api/automationService";
import { finiteNumber, nonEmptyString } from "../../utils/eventLog";

/** One change of a knob's value as the event log holds it. */
export interface KnobChange {
  /** The event's id. */
  id: string;
  at: string;
  from: number;
  to: number;
  /** The token subject that saved it; a deploy's clamp has none. */
  actor: string | undefined;
  /** A deploy moved the value back inside the knob's bounds. */
  clamped: boolean;
}

/** The changes of one knob among `events`, in the order sent (newest first). An entry without both numbers is skipped. */
export function knobChanges(events: readonly EventLogEntry[], name: string): KnobChange[] {
  return events.flatMap((event) => {
    const clamped = event.type === "knob_clamped";
    if ((!clamped && event.type !== "knob_changed") || event.detail.name !== name) return [];
    const from = finiteNumber(event.detail.previousValue);
    const to = finiteNumber(event.detail.newValue);
    if (from === null || to === null) return [];
    return [{ id: event.id, at: event.occurredAt, from, to, actor: nonEmptyString(event.detail.actor) ?? undefined, clamped }];
  });
}
