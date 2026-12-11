import { typeInWords } from "../../utils/eventLog";

type Detail = Record<string, unknown>;

interface Wording {
  title: string;
  /** One sentence from the detail, `null` when a field it needs is missing or not a number: no half sentence, no "NaN". */
  sentence: (detail: Detail) => string | null;
}

const num = (value: unknown): string | null =>
  typeof value === "number" && Number.isFinite(value) ? String(Math.round(value)) : null;

/** Fills `{name}` slots with the whole-number fields of the detail; `null` as soon as one is not a number. */
function fill(template: string, detail: Detail): string | null {
  const values = new Map<string, string>();
  for (const [, name = ""] of template.matchAll(/\{(\w+)\}/g)) {
    const value = num(detail[name]);
    if (value === null) return null;
    values.set(name, value);
  }
  return template.replace(/\{(\w+)\}/g, (_, name: string) => values.get(name) ?? "");
}

/** `earnings_stalled` fires on any of three readings, listed in `detail.reasons`; each has its own clause. */
const STALLED_CLAUSES: Record<string, string> = {
  no_earnings: "Nothing sold in the last {windowMinutes} min",
  credits_flat: "Credits flat for {windowHours} h",
  profit_drop: "Credits per hour fell to {latestCreditsPerHour} from {avg6hCreditsPerHour}",
};

/**
 * The six anomaly types automation-service emits (`anomaly.ts`, `fleetEvents.ts`), worded. The spec has no enum for
 * them, so this table is the list: a type without an entry reads as its name with spaces and has no sentence.
 */
const WORDING = {
  ship_idle: { title: "Ship idle", sentence: (d) => fill("Idle for {idleMinutes} min (limit {thresholdMinutes})", d) },
  earnings_stalled: {
    title: "Earnings stalled",
    sentence: (d) => {
      const reasons = Array.isArray(d.reasons) ? d.reasons : [];
      const clauses = reasons.flatMap((reason) => {
        const template = typeof reason === "string" ? STALLED_CLAUSES[reason] : undefined;
        const clause = template === undefined ? null : fill(template, d);
        return clause === null ? [] : [clause];
      });
      return clauses.length === 0 ? null : clauses.join("; ");
    },
  },
  consecutive_failures: { title: "Consecutive failures", sentence: (d) => fill("{failureCount} failures in a row (limit {limit})", d) },
  error_rate: {
    title: "Error rate",
    sentence: (d) => {
      const rate = typeof d.rate === "number" && Number.isFinite(d.rate) ? Math.round(d.rate * 100) : null;
      return rate === null ? null : fill(`${String(rate)}% of {totalEvents} events failed in the last {windowMinutes} min`, d);
    },
  },
  market_stale: {
    title: "Market prices stale",
    // `staleMinutes: null` is the detector's "never read in person"; a missing field says nothing.
    sentence: (d) => (d.staleMinutes === null ? "Prices never read in person" : fill("Prices not read in person for {staleMinutes} min", d)),
  },
  repeated_denied: { title: "Repeated denials", sentence: (d) => fill("{consecutiveFailures} identical denials in a row", d) },
} satisfies Record<string, Wording>;

export type AnomalyType = keyof typeof WORDING;
export const ANOMALY_TYPES = Object.keys(WORDING) as AnomalyType[];

const WORDINGS: ReadonlyMap<string, Wording> = new Map(Object.entries(WORDING));

/** The problem's title: worded for a known type, else the type with underscores as spaces. */
export const anomalyTitle = (type: string): string => WORDINGS.get(type)?.title ?? typeInWords(type);

/** One sentence from the detail, or `null`. */
export const anomalySentence = (type: string, detail: Detail): string | null => WORDINGS.get(type)?.sentence(detail) ?? null;

/** The delivery state to the supervisor in words; `attempts` counts rounds that failed to deliver. */
export function deliveryWords(deliveredAt: string | null, attempts: number): string {
  if (deliveredAt !== null) return "Delivered to the supervisor";
  if (attempts === 0) return "Not delivered to the supervisor yet";
  return `Not delivered to the supervisor: ${String(attempts)} ${attempts === 1 ? "try" : "tries"} failed`;
}
