import type { ConstructionMaterial, ConstructionProject } from "../api/automationService";
import { formatNumber } from "./formatNumber";
import { percentOf, readAge } from "./construction";
import { shortSymbol } from "./spaceTraders";

/** The wording of a construction project (meta#590): unread, unanswered and unknown are three sentences, never a 0. */

export const NOT_ANSWERED = "The project read did not answer";
export const NOT_READ = "Not read yet";

export const shipsWord = (ships: number): string => (ships === 0 ? "off" : ships === 1 ? "1 ship" : `${String(ships)} ships`);

/** "35 %" of a read site, or what stands in its place. */
export function progressWords(readAt: string | null, materials: readonly ConstructionMaterial[] | null): string {
  if (materials === null) return "—";
  if (readAt === null) return "not read yet";
  const percent = percentOf(materials);
  return percent === null ? "—" : `${String(percent)} %`;
}

const unreadWords = (n: number | null): string =>
  n === null ? "not every market is read yet" : `${formatNumber(n)} market${n === 1 ? "" : "s"} not read yet`;

/** One material's line under its bar; a material the service holds back says since when (meta#590). */
export function stateWords(m: ConstructionMaterial, systemSymbol: string, now: number): string {
  const words = sellerWords(m, systemSymbol, now);
  return m.remaining > 0 && m.blockedSince ? `${words} · not bought since ${since(m.blockedSince, now)} until the site is read again` : words;
}

function sellerWords(m: ConstructionMaterial, systemSymbol: string, now: number): string {
  if (m.remaining <= 0) return "Complete";
  if (m.state === "no-seller") return "No seller found in this system";
  if (m.state !== "sold" || m.seller === null) return `Unknown · ${unreadWords(m.unreadMarkets)}`;
  const { waypoint, price, readAt, leastCost } = m.seller;
  const age = readAt === null ? "price age not known" : `price ${readAge(readAt, now).replace("Read", "read")}`;
  return `Sold at ${shortSymbol(waypoint, systemSymbol)} · ${formatNumber(price)} cr · ${age} · at least ${formatNumber(leastCost)} cr for the rest`;
}

/** The "To finish" number and the sentence that names what is not in it. */
export function toFinish(project: ConstructionProject): { cost: string; sentence: string | null } {
  if (project.materials.every((m) => m.remaining <= 0)) return { cost: "Nothing is left to bring", sentence: null };
  const left = project.notInCost.map((symbol) => {
    const m = project.materials.find((x) => x.tradeSymbol === symbol);
    return `${symbol} (${m?.state === "unknown" ? `unknown, ${unreadWords(m.unreadMarkets)}` : "no seller found"})`;
  });
  const notIn = left.length === 0 ? "Every material still needed is in it." : `Not in it: ${left.join(", ")}.`;
  // The service sums "no price at all" to 0, so the materials decide whether there is a number.
  const priced = project.materials.some((m) => m.remaining > 0 && m.seller !== null);
  if (!priced || project.leastCost === null) return { cost: "Unknown: no price is known for what is still needed", sentence: notIn };
  return {
    cost: `at least ${formatNumber(project.leastCost)} cr`,
    sentence: `At the prices stored now; a price rises while we buy, so this is the least it costs. ${notIn}`,
  };
}

const HOUR_MS = 3_600_000;
/** A pace over less than this says more about one supply than about the pace. */
const MIN_PACE_SPAN_MS = HOUR_MS;

const durationWords = (ms: number): string =>
  ms < HOUR_MS
    ? `${String(Math.max(1, Math.round(ms / 60_000)))} min`
    : ms < 48 * HOUR_MS
      ? `${String(Math.round(ms / HOUR_MS))} h`
      : `${formatNumber(Math.round((ms / (24 * HOUR_MS)) * 10) / 10)} days`;

/** A time of day, with the date when it is not the day of `now`. */
function since(at: string, now: number): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "—";
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
}

/** What was brought of one material, "N since X". The pace ends at the site's read, never at `now`. */
export function broughtWords(m: ConstructionMaterial, readAt: string, now: number): string {
  if (m.supplied === null) return `${m.tradeSymbol}: not known, the site was not read lately`;
  const { units } = m.supplied;
  const words = `${formatNumber(units)} ${m.tradeSymbol} since ${since(m.supplied.since, now)}`;
  const span = Date.parse(readAt) - Date.parse(m.supplied.since);
  // Nothing is measured over no span: the count since the read itself is not a 0.
  if (units <= 0 && !(span > 0)) return `${m.tradeSymbol}: nothing to compare with yet`;
  if (units <= 0 || m.remaining <= 0 || !(span >= MIN_PACE_SPAN_MS)) return words;
  return `${words} · at this pace the rest takes about ${durationWords((m.remaining / units) * span)} (measured, not a forecast)`;
}
