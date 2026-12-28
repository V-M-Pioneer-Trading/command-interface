import type { MetricsContextParams } from "../../api/automationService";
import { useAnomaliesDigestQuery, useAutopilotStatusQuery, useMetricsContextQuery } from "../../hooks/queries";
import { formatNumber } from "../../utils/formatNumber";
import { autopilotView, type AutopilotView } from "./autopilotView";
import { openProblemCount } from "./openProblems";

/** What a number shows when its read has not answered: never 0. */
export const NO_ANSWER = "—";

/** How many of the newest rollups the average spans: automation-service's default read (`DEFAULT_CONTEXT_ROLLUP_LIMIT`). */
const AVERAGED_ROLLUPS = 10;

export function formatCreditsPerHour(value: number): string {
  return `${formatNumber(Math.round(value))} cr/h`;
}

export interface AutopilotFacts {
  /** The newest rollup's credits per hour, as shown. */
  creditsPerHour: string;
  /** The mean over the newest 10 rollups of that read, as shown. */
  windowAverage: string;
  /** How many rollups the average spans; `null` where there is no average. */
  rollupCount: number | null;
  /** Distinct `dedupeKey`s in the digest, as shown. */
  openProblems: string;
}

/**
 * The numbers the band's autopilot menu, the Overview map's strip and the Status tab's top line show. The menu and the
 * strip read with no params (the keys `["metricsContext"]` and `["anomaliesDigest"]`), so they never differ; the Status
 * tab passes its chart's read (20 rollups): same rule, not the same read, so it can differ from them for up to one
 * poll. A value exists
 * only while its read's `status` is success with an answer: pending, failed (a failed refetch too, which keeps old
 * data), "not configured" (`null`) and no rollups are all "—", never 0.
 */
export function useAutopilotFacts(params?: MetricsContextParams): AutopilotFacts {
  const metrics = useMetricsContextQuery(params);
  const digest = useAnomaliesDigestQuery();

  const rollups = metrics.status === "success" && metrics.data ? metrics.data.rollups.slice(0, AVERAGED_ROLLUPS) : [];
  const latest = rollups[0];
  const average = rollups.reduce((sum, r) => sum + r.creditsPerHour, 0) / (rollups.length || 1);

  return {
    creditsPerHour: latest ? formatCreditsPerHour(latest.creditsPerHour) : NO_ANSWER,
    windowAverage: latest ? formatCreditsPerHour(average) : NO_ANSWER,
    rollupCount: latest ? rollups.length : null,
    openProblems: digest.status === "success" && digest.data ? String(openProblemCount(digest.data.anomalies)) : NO_ANSWER,
  };
}

/** The average and how many rollups it spans, in words ("Average —" without an answer). */
export function averageWords({ rollupCount, windowAverage }: AutopilotFacts): string {
  return rollupCount === null ? "Average —" : `Average of ${String(rollupCount)} rollup${rollupCount === 1 ? "" : "s"}: ${windowAverage}`;
}

/**
 * The autopilot's state in words, from the status read's data as it stands: a failed refetch keeps the last known
 * state (and its Pause and Abort), only a status that never arrived is "unknown". The button and the Overview strip
 * both call this, so the words cannot drift.
 */
export function useAutopilotView(): AutopilotView {
  return autopilotView(useAutopilotStatusQuery().data);
}
