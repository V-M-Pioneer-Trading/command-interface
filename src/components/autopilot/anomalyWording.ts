import { finiteNumber, nonEmptyString, typeInWords, type Detail } from "../../utils/eventLog";
import { releaseWords } from "../../utils/constructionWords";
import { SHIP_CONDITION_TYPE, isConditionPart, partTitle } from "../ship/shipCondition";

const ACTION_WORDS: ReadonlyMap<unknown, string> = new Map([["buy", "purchase"], ["sell", "sale"], ["supply", "supply"]]);

/**
 * The trade a `trade_unclear` problem or event is about (meta#606): ship, good and "purchase", "sale" or, on a
 * construction site, "supply" (meta#589); `null` when one of them is missing.
 */
export function tradeOf(detail: Detail): { ship: string; good: string; action: string; units: number | null } | null {
  const ship = nonEmptyString(detail.shipSymbol);
  const good = nonEmptyString(detail.tradeSymbol);
  const action = ACTION_WORDS.get(detail.action);
  return ship === null || good === null || action === undefined ? null : { ship, good, action, units: finiteNumber(detail.units) };
}

/** What a ship that left a construction site holds (meta#590), `null` when one of the four is missing. */
export function leftoverOf(detail: Detail): { ship: string; site: string; goods: string; why: string | null } | null {
  const ship = nonEmptyString(detail.shipSymbol);
  const site = nonEmptyString(detail.waypoint);
  const good = nonEmptyString(detail.tradeSymbol);
  const units = finiteNumber(detail.units);
  return ship === null || site === null || good === null || units === null ? null : { ship, site, goods: `${String(units)} ${good}`, why: releaseWords(detail.reason) };
}

interface Wording {
  title: string;
  /** One sentence from the detail, `null` when a field it needs is missing or not a number: no half sentence, no "NaN". */
  sentence: (detail: Detail) => string | null;
}

const wholeNumberText = (value: unknown): string | null => {
  const n = finiteNumber(value);
  return n === null ? null : String(Math.round(n));
};

/** Fills `{name}` slots with the whole-number fields of the detail; `null` as soon as one is not a number. */
function fill(template: string, detail: Detail): string | null {
  const values = new Map<string, string>();
  for (const [, name = ""] of template.matchAll(/\{(\w+)\}/g)) {
    const value = wholeNumberText(detail[name]);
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

const COPY_KINDS: Record<string, string> = { ship: "Ship", contract: "Contract", agent: "Agent" };

/** `status (mode)` of a `{status, mode}` pair in the detail, or `null` when it is not that. */
function stateText(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const { status, mode } = value as Record<string, unknown>;
  return typeof status === "string" && typeof mode === "string" ? `${status} (${mode})` : null;
}

/**
 * The anomaly types automation-service emits, worded. Its spec lists them (`AnomalyType`) and a test checks this
 * table against that list: a type without an entry reads as its name with spaces and has no sentence.
 */
const ANOMALY_WORDING = {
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
      const rate = finiteNumber(d.rate);
      return rate === null ? null : fill(`${String(Math.round(rate * 100))}% of {totalEvents} events failed in the last {windowMinutes} min`, d);
    },
  },
  market_stale: {
    title: "Market prices stale",
    // `staleMinutes: null` is the detector's "never read in person"; a missing field says nothing.
    sentence: (d) => (d.staleMinutes === null ? "Prices never read in person" : fill("Prices not read in person for {staleMinutes} min", d)),
  },
  // reconcile found the stored copy different from the game and took the game's values (meta#297). `kind` is ship,
  // contract or agent, `subject` its symbol or id, `fields` the names that differed.
  copy_difference: {
    title: "Stored copy corrected",
    sentence: (d) => {
      const kind = typeof d.kind === "string" ? COPY_KINDS[d.kind] : undefined;
      const fields = Array.isArray(d.fields) && d.fields.length > 0 && d.fields.every((f) => typeof f === "string") ? d.fields.join(", ") : null;
      if (kind === undefined || typeof d.subject !== "string" || d.subject === "" || fields === null) return null;
      return `${kind} ${d.subject}: ${fields} differed from the game; the stored copy now holds the game's values.`;
    },
  },
  // A restart found the autopilot live or paused and resumed it in shadow. `detail.message` is backend prose; the words come from the two states.
  autopilot_resumed_in_shadow: {
    title: "Autopilot resumed in shadow",
    sentence: (d) => {
      const was = stateText(d.was);
      const now = stateText(d.now);
      return was === null || now === null ? null : `Was ${was} before the restart; now ${now}.`;
    },
  },
  repeated_denied: { title: "Repeated denials", sentence: (d) => fill("{consecutiveFailures} identical denials in a row", d) },
  // A purchase or sale with a lost answer that no reconcile has settled within the limit (meta#606).
  trade_unclear: {
    title: "Trade unclear",
    sentence: (d) => {
      const trade = tradeOf(d);
      if (trade?.units == null) return null;
      return `At the time limit it was still unknown whether the ${trade.action} of ${String(trade.units)} ${trade.good} by ${trade.ship} happened. Check the ship; if you hold it, hand it back.`;
    },
  },
  // The game refused a refuel for ten minutes and the ship cannot fly on without it (meta#634): it is the operator's.
  refuel_refused: {
    title: "Refuel refused",
    sentence: (d) => {
      const ship = nonEmptyString(d.shipSymbol);
      const at = nonEmptyString(d.waypoint);
      return ship === null || !at?.includes("-") ? null : `The game refused fuel for ${ship} at ${at} and it cannot fly on. Refuel or move it, then hand it back.`;
    },
  },
  // A ship left a construction site with material aboard (meta#590): it is the operator's until he gives it back.
  construction_leftover: {
    title: "Material left aboard",
    sentence: (d) => {
      const left = leftoverOf(d);
      if (left === null) return null;
      const why = left.why === null ? "" : `: ${left.why}`;
      return `${left.ship} left the construction site ${left.site} with ${left.goods} aboard${why}. It is in manual control: sell, jettison or keep the goods, then give the ship back.`;
    },
  },
  // A worn ship (meta#527): the worst of frame, reactor and engine under the knob's threshold.
  [SHIP_CONDITION_TYPE]: {
    title: "Ship condition low",
    sentence: (d) => {
      const ship = nonEmptyString(d.shipSymbol);
      return ship === null || !isConditionPart(d.part) ? null : fill(`${partTitle(d.part)} at {conditionPercent} % on ${ship} (limit {thresholdPercent} %)`, d);
    },
  },
} satisfies Record<string, Wording>;

export type AnomalyType = keyof typeof ANOMALY_WORDING;
// Boundary: `Object.keys` types the keys as `string[]`; these are the keys of the table above.
export const ANOMALY_TYPES = Object.keys(ANOMALY_WORDING) as AnomalyType[];

const WORDING_BY_TYPE: ReadonlyMap<string, Wording> = new Map(Object.entries(ANOMALY_WORDING));

/** The problem's title: worded for a known type, else the type with underscores as spaces. */
export const anomalyTitle = (type: string): string => WORDING_BY_TYPE.get(type)?.title ?? typeInWords(type);

/** One sentence from the detail, or `null`. */
export const anomalySentence = (type: string, detail: Detail): string | null => WORDING_BY_TYPE.get(type)?.sentence(detail) ?? null;

/** A problem as its card words it: the title, one sentence (or `null`) and the whole detail for the "Details" button (`null` when it is empty). */
export function problemWords(type: string, detail: Detail): { title: string; sentence: string | null; detail: Detail | null } {
  return { title: anomalyTitle(type), sentence: anomalySentence(type, detail), detail: Object.keys(detail).length === 0 ? null : detail };
}

/** The delivery state to the supervisor in words; `attempts` counts rounds that failed to deliver. */
export function deliveryWords(deliveredAt: string | null, attempts: number): string {
  if (deliveredAt !== null) return "Delivered to the supervisor";
  if (attempts === 0) return "Not delivered to the supervisor yet";
  return `Not delivered to the supervisor: ${String(attempts)} ${attempts === 1 ? "try" : "tries"} failed`;
}
