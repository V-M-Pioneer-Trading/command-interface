import type { EventLogEntry } from "../../api/automationService";
import { workKindLabel } from "../fleet/fleetView";

/** Longest value of a `key: value` pair in a summary; longer is cut and ends in "…". */
const VALUE_CUT = 40;
const PAIRS = 3;

type Detail = Record<string, unknown>;

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const finite = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const record = (value: unknown): Detail | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Detail) : null;

/** The planner's two decision layouts (automation-service `plannerDecision.ts`): the chosen kind and its score field. */
const CHOICES: Record<string, { label: string; score: string }> = {
  mine: { label: workKindLabel("mining"), score: "miningScore" },
  contract: { label: workKindLabel("contract"), score: "contractScore" },
  scout: { label: workKindLabel("scout"), score: "scoutScore" },
};
const NO_TARGET = "No target";
const ASSIGNMENT_TYPES = new Set(["planner_assignment", "planner_shadow_assignment"]);

/**
 * A planner decision in one phrase: ship, chosen kind of work, score of that kind ("S-1 · Mining · score 12"). The ship
 * sits at the top of `detail` for mining and none, under `miningDetail` for contract and scout. The score is rounded to a
 * whole number so float noise does not break a run of equal decisions. `null` when `detail` is not a decision.
 * shortcut: a score that drifts across a .5 boundary splits a run; shadow decisions replay identically, so it is rare, upgrade
 * to a coarser bucket if the live log shows it.
 */
function assignmentSummary(detail: Detail): string | null {
  const chosen = text(detail.chosenKind);
  if (chosen === null) return null;
  const ship = text(detail.shipSymbol) ?? text(record(detail.miningDetail)?.shipSymbol);
  let parts: (string | null)[];
  if (chosen === "none") parts = [ship, NO_TARGET];
  else {
    const choice = CHOICES[chosen];
    if (!choice) return null;
    const score = finite(detail[choice.score]);
    parts = [ship, choice.label, score === null ? null : `score ${String(Math.round(score))}`];
  }
  return parts.filter((p) => p !== null).join(" · ");
}

/** A value as plain words, never JSON: a list of plain values is joined, anything nested is counted. */
function plain(value: unknown): string {
  if (value === null || value === undefined) return "none";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const count = (n: number, noun: string) => `${String(n)} ${noun}${n === 1 ? "" : "s"}`;
  if (Array.isArray(value)) {
    return value.every((v) => v === null || typeof v !== "object") ? value.map(plain).join(" / ") : count(value.length, "item");
  }
  return count(Object.keys(value).length, "field");
}

const cut = (value: string): string => (value.length > VALUE_CUT ? `${value.slice(0, VALUE_CUT)}…` : value);

/** The first few `key: value` pairs of a detail, for a type with no rule of its own. */
function pairsSummary(detail: Detail): string {
  return Object.entries(detail)
    .slice(0, PAIRS)
    .map(([key, value]) => `${key}: ${cut(plain(value))}`)
    .join(", ");
}

/** One event as the Log words it: what happened, short. Empty for an event with no detail. */
export function eventSummary(event: Pick<EventLogEntry, "type" | "detail">): string {
  const detail = event.detail;
  return (ASSIGNMENT_TYPES.has(event.type) ? assignmentSummary(detail) : null) ?? pairsSummary(detail);
}

/** A run of consecutive events of one type and one summary, one line of the Log. */
export interface EventRun {
  /** The oldest event's id: a run grows at its newest end, so this key holds across reads and keeps an opened line open. */
  key: string;
  type: string;
  summary: string;
  count: number;
  /** The run's earliest and latest `occurredAt`. */
  firstAt: string;
  lastAt: string;
  /** The newest event of the run: its detail is what a click opens. */
  newest: EventLogEntry;
}

/** Runs of consecutive equal events (same type, same summary) in the order given, which is newest first. */
export function groupEvents(events: readonly EventLogEntry[]): EventRun[] {
  const runs: EventRun[] = [];
  for (const event of events) {
    const summary = eventSummary(event);
    const run = runs.at(-1);
    if (run?.type === event.type && run.summary === summary) {
      run.count += 1;
      run.key = event.id;
      run.firstAt = event.occurredAt;
    } else {
      runs.push({ key: event.id, type: event.type, summary, count: 1, firstAt: event.occurredAt, lastAt: event.occurredAt, newest: event });
    }
  }
  return runs;
}
