import { useAnomaliesDigestQuery, useAutopilotStatusQuery, useFleetEarningsQuery } from "../../hooks/queries";
import { countingSince, knownMoney } from "../../utils/earnings";
import { formatNumber } from "../../utils/formatNumber";
import { autopilotView, type AutopilotView } from "./autopilotView";
import { splitProblems } from "./openProblems";

/** What a number shows when its read has not answered: never 0. */
export const NO_ANSWER = "—";

export function formatCreditsPerHour(value: number | null): string {
  return value === null ? NO_ANSWER : `${formatNumber(Math.round(value))} cr/h`;
}

export interface AutopilotFacts {
  /** The newest hour's net, as shown. */
  creditsPerHour: string;
  /** The mean net of the covered hours of the same read, as shown. */
  windowAverage: string;
  /** How many hours the average spans. */
  coveredHours: number;
  /** Since when the ledger counts, while the window is not fully covered; else `null`. */
  note: string | null;
  /** The open problems of the digest (`splitProblems`), as shown. */
  openProblems: string;
  /** How many problems of the same read are acknowledged; 0 while it has not answered. */
  acknowledgedProblems: number;
}

/**
 * The numbers the band's autopilot menu, the Overview map's strip and the Status tab's top line show: one earnings read
 * and one digest read with no params, so they never differ. A value exists only while its read's `status` is success:
 * pending and failed (a failed refetch too, which keeps old data) are "—", never 0.
 */
export function useAutopilotFacts(): AutopilotFacts {
  const earnings = useFleetEarningsQuery();
  const digest = useAnomaliesDigestQuery();

  const data = earnings.status === "success" ? earnings.data : undefined;
  const latest = data?.buckets[0];
  const covered = (data?.buckets ?? []).flatMap((b) => (b.covered && b.money ? [b.money.net] : []));
  const average = covered.length === 0 ? null : covered.reduce((sum, net) => sum + net, 0) / covered.length;

  const problems = digest.status === "success" && digest.data ? splitProblems(digest.data.anomalies) : null;

  return {
    creditsPerHour: formatCreditsPerHour(knownMoney(latest?.money?.net, latest?.covered ?? false)),
    windowAverage: formatCreditsPerHour(average),
    coveredHours: covered.length,
    note: data && !data.total.covered ? countingSince(data.countsSince) : null,
    openProblems: problems ? String(problems.open.length) : NO_ANSWER,
    acknowledgedProblems: problems?.acknowledged.length ?? 0,
  };
}

/** The average and how many hours it spans, in words ("Average —" with no covered hour). */
export function averageWords({ coveredHours, windowAverage }: AutopilotFacts): string {
  return coveredHours === 0 ? "Average —" : `Average over ${String(coveredHours)} h: ${windowAverage}`;
}

/**
 * The autopilot's state in words, from the status read's data as it stands: a failed refetch keeps the last known
 * state (and its Pause and Abort), only a status that never arrived is "unknown". The button and the Overview strip
 * both call this, so the words cannot drift.
 */
export function useAutopilotView(): AutopilotView {
  return autopilotView(useAutopilotStatusQuery().data);
}
