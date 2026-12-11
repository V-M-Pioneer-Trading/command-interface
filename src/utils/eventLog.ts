/** A type name from automation-service in words: underscores as spaces, the first letter capital
 * (`planner_shadow_assignment` → "Planner shadow assignment"). Also the title of an anomaly type with no wording of its own. */
export function typeInWords(type: string): string {
  const words = type.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** An event/anomaly `detail` is arbitrary JSON from automation-service: shown whole, two-space indented, only on demand. */
export function prettyDetail(detail: Record<string, unknown>): string {
  return JSON.stringify(detail, null, 2);
}

export function formatEventTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
