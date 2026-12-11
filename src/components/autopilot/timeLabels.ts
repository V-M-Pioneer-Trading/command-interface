import type { MetricsRollup } from "../../api/automationService";

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** The most time labels the x axis prints, however many rollups there are. */
const MAX_TIME_LABELS = 6;

/**
 * The x axis labels for a chronological series: the first and the last sample and up to four evenly spaced between,
 * at most `MAX_TIME_LABELS`, each text once (a sample whose minute an earlier label already shows gets none).
 */
export function timeLabels(chronological: readonly MetricsRollup[]): { index: number; text: string }[] {
  const count = Math.min(chronological.length, MAX_TIME_LABELS);
  const labels: { index: number; text: string }[] = [];
  for (let i = 0; i < count; i++) {
    const index = count === 1 ? 0 : Math.round((i * (chronological.length - 1)) / (count - 1));
    const text = formatTime(chronological[index]?.windowEnd ?? "");
    if (!labels.some((l) => l.text === text)) labels.push({ index, text });
  }
  return labels;
}
