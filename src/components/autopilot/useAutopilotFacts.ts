import { useAnomaliesDigestQuery, useAutopilotStatusQuery, useMetricsContextQuery } from "../../hooks/queries";
import { formatNumber } from "../../utils/formatNumber";
import { autopilotView, type AutopilotView } from "./autopilotView";
import { openProblemCount } from "./openProblems";

/** What a number shows when its read has not answered: never 0. */
export const NO_ANSWER = "—";

export function formatCreditsPerHour(value: number): string {
  return `${formatNumber(Math.round(value))} cr/h`;
}

export interface AutopilotFacts {
  /** The newest rollup's credits per hour, as shown. */
  creditsPerHour: string;
  /** The mean over the rollups of that same read (the service's default 10 newest), as shown. */
  windowAverage: string;
  /** How many rollups the average spans; `null` where there is no average. */
  rollupCount: number | null;
  /** Distinct `dedupeKey`s in the digest, as shown. */
  openProblems: string;
}

/**
 * The numbers the band's autopilot menu and the Overview's status band both show, read with no params (the keys
 * `["metricsContext"]` and `["anomaliesDigest"]`), so one component can never show another number. A value exists
 * only while its read's `status` is success with an answer: pending, failed (a failed refetch too, which keeps old
 * data), "not configured" (`null`) and no rollups are all "—", never 0.
 */
export function useAutopilotFacts(): AutopilotFacts {
  const metrics = useMetricsContextQuery();
  const digest = useAnomaliesDigestQuery();

  const rollups = metrics.status === "success" && metrics.data ? metrics.data.rollups : [];
  const latest = rollups[0];
  const average = rollups.reduce((sum, r) => sum + r.creditsPerHour, 0) / (rollups.length || 1);

  return {
    creditsPerHour: latest ? formatCreditsPerHour(latest.creditsPerHour) : NO_ANSWER,
    windowAverage: latest ? formatCreditsPerHour(average) : NO_ANSWER,
    rollupCount: latest ? rollups.length : null,
    openProblems: digest.status === "success" && digest.data ? String(openProblemCount(digest.data.anomalies)) : NO_ANSWER,
  };
}

/**
 * The autopilot's state in words, from the status read's data as it stands: a failed refetch keeps the last known
 * state (and its Pause and Abort), only a status that never arrived is "unknown". The button and the Overview band
 * both call this, so the words cannot drift.
 */
export function useAutopilotView(): AutopilotView {
  return autopilotView(useAutopilotStatusQuery().data);
}
