/** An event or anomaly `detail`: arbitrary JSON from automation-service. */
export type Detail = Record<string, unknown>;

/** A type name from automation-service in words: underscores as spaces, the first letter capital
 * (`planner_shadow_assignment` → "Planner shadow assignment"). Also the title of an anomaly type with no wording of its own. */
export function typeInWords(type: string): string {
  const words = type.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A detail shown whole, two-space indented, only on demand. */
export function prettyDetail(detail: Detail): string {
  return JSON.stringify(detail, null, 2);
}

/** The value when it is a finite number, else `null`: a detail field is whatever the writer put there. */
export function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The value when it is a non-empty string, else `null`. */
export function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export function formatEventTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
