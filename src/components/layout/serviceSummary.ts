import type { HealthResult } from "../../api/healthService";

export type ServicesTone = "unknown" | "up" | "down";

export interface ServicesSummary {
  tone: ServicesTone;
  /** The button's text. */
  label: string;
}

/**
 * The services button's text from the last health answer. `total` is the number of probed services; `results`
 * is `undefined` before the first answer. A down service is named by the first one failing in list order.
 */
export function summarizeServices(results: readonly HealthResult[] | undefined, total: number): ServicesSummary {
  if (!results) return { tone: "unknown", label: `–/${String(total)} services` };
  const up = results.filter((r) => r.status === "up").length;
  const firstDown = results.find((r) => r.status === "down");
  const count = `${String(up)}/${String(total)} services`;
  return firstDown
    ? { tone: "down", label: `${count} · ${firstDown.label} down` }
    : { tone: "up", label: count };
}
