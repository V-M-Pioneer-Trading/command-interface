/** What a condition's button does (the Work tool's card): orbit the ship, open Parts, or draw a course to the nearest place of the needed kind. */
export type FixId = "orbit" | "parts" | "course";

/**
 * One condition of a job, in the order its gate checks them. The gate's reason is the first unmet one (`firstUnmet`), so the
 * Work card, which lists them all, cannot disagree with the button's `title`.
 */
export interface Condition {
  /** The gate's own text: what the button's title says while this one is the first unmet. */
  reason: string;
  /** The same condition said as a fact, for the card while it holds ("In orbit"). */
  label: string;
  met: boolean;
  fix?: FixId | undefined;
}

export const firstUnmet = (conditions: readonly Condition[]): string | undefined => conditions.find((c) => !c.met)?.reason;

/** The leading condition of every job: the hand-control lock, scope and one action in flight. Absent when nothing blocks. */
export const blockedCondition = (blocked: string | null): Condition[] => (blocked === null ? [] : [{ reason: blocked, label: blocked, met: false }]);
