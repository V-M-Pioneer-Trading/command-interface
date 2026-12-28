import { useState } from "react";
import type { Knob } from "../../api/automationService";

/** The number a typed text stands for; `null` for blank or unfinished text, which is never taken as 0. */
export function draftNumber(text: string): number | null {
  const n = Number(text);
  return text.trim() === "" || !Number.isFinite(n) ? null : n;
}

/** How far one press of - or + goes (ruling on meta#442): by the knob's bounds, for large ones by the value's size. */
function stepSize(knob: Knob, n: number): number {
  if (knob.max <= 5) return 0.05;
  if (knob.max <= 200) return knob.max <= 20 && knob.min >= 1 ? 1 : 0.5;
  const a = Math.abs(n);
  const magnitude = Math.floor(Math.log10(Math.max(1, a || Math.abs(knob.default))));
  return Math.max(1, 10 ** (magnitude - (String(a).length > 1 ? 1 : 0)));
}

/** The value after one press: rounded to two decimals and kept inside the bounds. Only a press rounds. */
export function stepKnob(knob: Knob, text: string, direction: 1 | -1): number {
  const n = draftNumber(text) ?? knob.value;
  const next = Math.round((n + direction * stepSize(knob, n)) * 100) / 100;
  return Math.min(knob.max, Math.max(knob.min, next));
}

interface Draft {
  text: string;
  /** The server value this draft was last held against. */
  seen: number;
}

/**
 * The typed, unsaved values by knob name, held by the Knobs tab: a row and the card are views of them, so no pick,
 * filter, poll or failed read drops one. A knob without an entry shows the server's value. When the server value of a
 * drafted knob moves, the draft goes if it says the new value (own save landed) or the old one (nothing was open);
 * anything else is the operator's and stays.
 */
export function useKnobDrafts(knobs: readonly Knob[] | undefined) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map());

  // Adjusting state while rendering (react.dev "You Might Not Need an Effect"): no frame shows the old draft beside
  // the new server value.
  let adopted: Map<string, Draft> | undefined;
  for (const knob of knobs ?? []) {
    const draft = drafts.get(knob.name);
    if (!draft || draft.seen === knob.value) continue;
    adopted ??= new Map(drafts);
    const n = draftNumber(draft.text);
    if (n !== null && (n === knob.value || n === draft.seen)) adopted.delete(knob.name);
    else adopted.set(knob.name, { text: draft.text, seen: knob.value });
  }
  if (adopted) setDrafts(adopted);
  const current = adopted ?? drafts;

  return {
    textOf: (knob: Knob) => current.get(knob.name)?.text ?? String(knob.value),
    /** A value that differs from the server's: what "not saved" and Save mean. */
    isOpen: (knob: Knob) => {
      const draft = current.get(knob.name);
      return draft !== undefined && draftNumber(draft.text) !== knob.value;
    },
    setText: (knob: Knob, text: string) => {
      setDrafts((prev) => new Map(prev).set(knob.name, { text, seen: knob.value }));
    },
  };
}
