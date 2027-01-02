import type { EventLogEntry } from "../../api/automationService";
import { finiteNumber, nonEmptyString, type Detail } from "../../utils/eventLog";
import { workKindLabel } from "../fleet/fleetView";
import { releaseWords, skipWords } from "../../utils/constructionWords";
import { leftoverOf, tradeOf } from "./anomalyWording";
import { PUT_OFF_WORDS } from "../contracts/decisionWords";

/** Longest value of a `key: value` pair in a summary; longer is cut and ends in "…". */
const VALUE_CUT = 40;
const PAIRS = 3;

const record = (value: unknown): Detail | null =>
  // Boundary: a nested JSON object in a detail is a string-keyed record.
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Detail) : null;

const scoreOf = (field: string) => (detail: Detail): string | null => {
  const score = finiteNumber(detail[field]);
  return score === null ? null : `score ${String(Math.round(score))}`;
};

/**
 * The planner's decision layouts (automation-service `plannerDecision.ts`): the chosen kind, its label and what follows it
 * in the summary. A scout decision names its market instead of a score: the score is credits per hour of a staleness that
 * grows with the clock, so it differs on every tick and would never let a run of equal decisions collapse.
 */
const CHOICES: Record<string, { label: string; then: (detail: Detail) => string | null }> = {
  mine: { label: workKindLabel("mining"), then: scoreOf("miningScore") },
  contract: { label: workKindLabel("contract"), then: scoreOf("contractScore") },
  scout: { label: workKindLabel("scout"), then: (detail) => nonEmptyString(detail.scoutWaypoint) },
};
const NO_TARGET = "No target";
const ASSIGNMENT_TYPES = new Set(["planner_assignment", "planner_shadow_assignment"]);

/**
 * A planner decision in one phrase: ship, chosen kind of work, score of that kind ("S-1 · Mining · score 12") or the market
 * to scout ("S-3 · Scout · X1-A-M5"). The ship
 * sits at the top of `detail` for mining and none, under `miningDetail` for contract and scout. The score is rounded to a
 * whole number so float noise does not break a run of equal decisions. `null` when `detail` is not a decision.
 * shortcut: a score that drifts across a .5 boundary splits a run; shadow decisions replay identically, so it is rare, upgrade
 * to a coarser bucket if the live log shows it.
 */
function assignmentSummary(detail: Detail): string | null {
  const chosen = nonEmptyString(detail.chosenKind);
  if (chosen === null) return null;
  const ship = nonEmptyString(detail.shipSymbol) ?? nonEmptyString(record(detail.miningDetail)?.shipSymbol);
  let parts: (string | null)[];
  if (chosen === "none") parts = [ship, NO_TARGET];
  else {
    const choice = CHOICES[chosen];
    if (!choice) return null;
    parts = [ship, choice.label, choice.then(detail)];
  }
  return parts.filter((p) => p !== null).join(" · ");
}

/** A value as plain words, never JSON: a list of plain values is joined, anything nested is counted. */
function plainValue(value: unknown): string {
  if (value === null || value === undefined) return "none";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const count = (n: number, noun: string) => `${String(n)} ${noun}${n === 1 ? "" : "s"}`;
  if (Array.isArray(value)) {
    return value.every((v) => v === null || typeof v !== "object") ? value.map(plainValue).join(" / ") : count(value.length, "item");
  }
  return count(Object.keys(value).length, "field");
}

const cutAtLimit = (value: string): string => (value.length > VALUE_CUT ? `${value.slice(0, VALUE_CUT)}…` : value);

/** The first few `key: value` pairs of a detail, for a type with no rule of its own. */
function pairsSummary(detail: Detail): string {
  return Object.entries(detail)
    .slice(0, PAIRS)
    .map(([key, value]) => `${key}: ${cutAtLimit(plainValue(value))}`)
    .join(", ");
}

/**
 * A contract the operator accepted by hand (meta#193), "<contract> accepted by <actor>". The generic pairs would drop it:
 * the detail is stored as jsonb, which reorders keys, so `by` and `actor` can sit past the third one. The contract id keeps
 * two contracts accepted by one person from collapsing into one run. `null` for an accept the autopilot made.
 */
function operatorAcceptSummary(detail: Detail): string | null {
  if (detail.by !== "operator") return null;
  const contract = nonEmptyString(detail.contractId);
  const who = `accepted by ${nonEmptyString(detail.actor) ?? "operator"}`;
  return contract === null ? who : `${contract.slice(0, 8)} ${who}`;
}

/** A contract id short enough to read and long enough to keep two contracts apart. */
const contractName = (value: unknown): string | null => nonEmptyString(value)?.slice(0, 8) ?? null;

const dateTimeText = (value: unknown): string | null => {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : new Date(time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
};

const priceText = (value: unknown): string => {
  const price = finiteNumber(value);
  return price === null ? "" : ` (price seen: ${String(price)} credits each)`;
};

/**
 * Why a contract's goods are not bought at a market (meta#607): `price: null` is a market that showed none, a missing
 * price or loss is left out. `null` without the good and the market.
 */
function tooDearText(detail: Detail): string | null {
  const good = nonEmptyString(detail.tradeSymbol);
  const market = nonEmptyString(detail.market);
  if (good === null || market === null) return null;
  if (detail.price === null) return `${market} shows no price for ${good}`;
  const price = finiteNumber(detail.price);
  const loss = finiteNumber(detail.loss);
  const at = price === null ? "" : `at ${String(price)} credits each, `;
  // `loss` is measured against the whole contract, or for a half-bought one against what it still pays: the words hold
  // for both, and name no amount where it is 0.
  const cost = loss === null || loss <= 0 ? "not pay" : `cost ${String(loss)} credits more than the contract pays for it`;
  return `${at}getting the ${good} still needed from ${market} would ${cost}`;
}

/** What stays in the hold of a ship that no longer works the contract; empty when none or not said. */
const aboardText = (detail: Detail): string => {
  const units = finiteNumber(detail.unitsAboard);
  const good = nonEmptyString(detail.tradeSymbol);
  return units === null || units <= 0 || good === null ? "" : `; ${String(units)} ${good} stays aboard`;
};

const ENDED_REASONS: ReadonlyMap<unknown, string> = new Map([
  ["deadline-passed", "its deadline passed before it was completed"],
  ["missing", "the game no longer lists it"],
]);

/** A construction event's ship, site and "40 IRON_ORE", each `null` when not said (meta#590). */
const siteParts = (d: Detail) => {
  const good = nonEmptyString(d.tradeSymbol);
  const units = finiteNumber(d.units);
  return { ship: nonEmptyString(d.shipSymbol), site: nonEmptyString(d.waypoint), good, goods: good === null || units === null ? null : `${String(units)} ${good}` };
};
const because = (reason: unknown, words = releaseWords): string => {
  const why = words(reason);
  return why === null ? "" : `: ${why}`;
};

/** Why the autopilot handed a ship to the operator, for the reasons that have words (meta#590, meta#634). */
const HANDED_OVER: ReadonlyMap<unknown, string> = new Map([
  ["construction_leftover", "material from a construction site is left aboard"],
  ["refuel_refused", "the game refused fuel and it cannot fly on"],
]);

const CONSTRUCTION_SENTENCES: readonly (readonly [string, (d: Detail) => string | null])[] = [
  [
    "construction_assigned",
    (d) => {
      const { ship, site, goods } = siteParts(d);
      if (ship === null || site === null || goods === null) return null;
      const market = nonEmptyString(d.market);
      return market === null ? `${ship} set to bring the ${goods} aboard to ${site}` : `${ship} set to bring ${goods} from ${market} to ${site}`;
    },
  ],
  [
    "construction_purchase",
    (d) => {
      const { ship, site: market, goods } = siteParts(d);
      const price = finiteNumber(d.totalPrice);
      if (ship === null || market === null || goods === null) return null;
      return `${ship} bought ${goods} at ${market} for the construction site${price === null ? "" : ` (${String(price)} credits)`}`;
    },
  ],
  [
    "construction_purchase_skipped",
    (d) => {
      const { ship } = siteParts(d);
      return ship === null ? null : `${ship} buys no more for the construction site${because(d.reason, skipWords)}`;
    },
  ],
  [
    "construction_supplied",
    (d) => {
      const { ship, site, goods } = siteParts(d);
      if (ship === null || site === null || goods === null) return null;
      const fulfilled = finiteNumber(d.fulfilled);
      const required = finiteNumber(d.required);
      const there = fulfilled === null || required === null ? "" : ` (${String(fulfilled)} of ${String(required)} there)`;
      return `${ship} supplied ${goods} to ${site}${there}`;
    },
  ],
  [
    "construction_supply_refused",
    (d) => {
      const { ship, site, good } = siteParts(d);
      return ship === null || site === null || good === null ? null : `The site ${site} did not take ${good} from ${ship}`;
    },
  ],
  [
    "construction_released",
    (d) => {
      const { ship, site } = siteParts(d);
      return ship === null || site === null ? null : `${ship} left the construction site ${site}${because(d.reason)}`;
    },
  ],
  [
    "construction_leftover",
    (d) => {
      const left = leftoverOf(d);
      return left === null ? null : `${left.ship} left the construction site ${left.site} with ${left.goods} aboard${because(d.reason)}; sell, jettison or keep it, then give the ship back`;
    },
  ],
  [
    "construction_cycle_done",
    (d) => {
      const { ship, site, good } = siteParts(d);
      return ship === null || site === null || good === null ? null : `${ship} finished a construction cycle at ${site} (${good})`;
    },
  ],
  [
    "construction_ships_changed",
    (d) => {
      const system = nonEmptyString(d.systemSymbol);
      const from = finiteNumber(d.from);
      const to = finiteNumber(d.to);
      if (system === null || from === null || to === null) return null;
      return `Ships set on the construction site of ${system}: ${String(from)} → ${String(to)}${d.reason === "universe_reset" ? " (universe reset)" : ""}`;
    },
  ],
  [
    "ship_manual_control_taken",
    (d) => {
      const { ship } = siteParts(d);
      const why = HANDED_OVER.get(d.reason);
      return ship === null || why === undefined ? null : `${ship} handed to you: ${why}`;
    },
  ],
];

/** A refused refuel (meta#634): waited out once a minute, then the ship goes to the operator. */
const refusedAt = (d: Detail): string | null => {
  const ship = nonEmptyString(d.shipSymbol);
  const at = nonEmptyString(d.waypoint);
  return ship === null || at === null ? null : `${ship}: the game refused fuel at ${at}`;
};
const withTail = (tail: string) => (d: Detail) => {
  const head = refusedAt(d);
  return head === null ? null : `${head}${tail}`;
};

/**
 * Events worded in a sentence. `null` when the ship or what it is about is missing: the generic pairs then show what
 * there is. A field that is only extra is left out of the sentence.
 */
const SENTENCES: ReadonlyMap<string, (detail: Detail) => string | null> = new Map([
  ...CONSTRUCTION_SENTENCES,
  ["refuel_waiting", withTail("; it asks again in a minute")],
  ["refuel_refused", withTail(" and it cannot fly on")],
  [
    "contract_not_flyable",
    (d: Detail) => {
      const ship = nonEmptyString(d.shipSymbol);
      const contract = contractName(d.contractId);
      if (ship === null || contract === null) return null;
      const mode = nonEmptyString(d.flightMode);
      return `${ship} left contract ${contract} open: in ${mode ?? "its flight"} mode it cannot fly it, would earn too little or would cut into the reserve`;
    },
  ],
  [
    "contract_deadline_unreachable",
    (d: Detail) => {
      const ship = nonEmptyString(d.shipSymbol);
      const contract = contractName(d.contractId);
      if (ship === null || contract === null) return null;
      const arrival = dateTimeText(d.arrival);
      const deadline = dateTimeText(d.deadline);
      const times = arrival === null || deadline === null ? "" : ` (expected last arrival ${arrival}, deadline ${deadline})`;
      return `${ship} buys no more for contract ${contract}: what is still owed cannot be delivered before the deadline${times}`;
    },
  ],
  [
    "contract_market_changed",
    (d: Detail) => {
      const ship = nonEmptyString(d.shipSymbol);
      const contract = contractName(d.contractId);
      const next = nonEmptyString(d.nextMarket);
      const why = tooDearText(d);
      return ship === null || contract === null || next === null || why === null ? null : `${ship}, contract ${contract}: ${why}; it goes on to ${next}`;
    },
  ],
  [
    "contract_put_off",
    (d: Detail) => {
      const ship = nonEmptyString(d.shipSymbol);
      const contract = contractName(d.contractId);
      const why = tooDearText(d);
      return ship === null || contract === null || why === null ? null : `${ship} put contract ${contract} off: ${why}, and ${PUT_OFF_WORDS.noMarket}${aboardText(d)}`;
    },
  ],
  [
    "contract_ended_undelivered",
    (d: Detail) => {
      const ship = nonEmptyString(d.shipSymbol);
      const contract = contractName(d.contractId);
      if (ship === null || contract === null) return null;
      return `${ship} gave up contract ${contract}: ${ENDED_REASONS.get(d.reason) ?? "it can no longer be completed"}${aboardText(d)}`;
    },
  ],
  [
    "trade_unclear_limit",
    (d: Detail) => {
      const trade = tradeOf(d);
      if (trade?.units == null) return null;
      return `${trade.ship}: still unknown whether the ${trade.action} of ${String(trade.units)} ${trade.good}${priceText(d.unitPrice)} happened`;
    },
  ],
  [
    "trade_unclear_settled",
    (d: Detail) => {
      const trade = tradeOf(d);
      if (trade === null) return null;
      // Nothing traded carries 0 units: the number would not say what was tried.
      if (d.happened === false) return `${trade.ship}: the ${trade.action} of ${trade.good} did not happen`;
      if (d.happened !== true || trade.units === null) return null;
      return `${trade.ship}: the ${trade.action} of ${String(trade.units)} ${trade.good}${priceText(d.unitPrice)} did happen`;
    },
  ],
]);

/** One event as the Log words it: what happened, short. Empty for an event with no detail. */
export function eventSummary(event: Pick<EventLogEntry, "type" | "detail">): string {
  const detail = event.detail;
  const own = ASSIGNMENT_TYPES.has(event.type) ? assignmentSummary(detail) : event.type === "contract_accepted" ? operatorAcceptSummary(detail) : (SENTENCES.get(event.type)?.(detail) ?? null);
  return own ?? pairsSummary(detail);
}

/** A run of consecutive events of one type and one summary, one line of the Log. */
export interface EventRun {
  /** The oldest event's id: a React key. A run also loses its oldest events to the window, so the key changes then; an opened line is kept by `openedIds`, not by this. */
  key: string;
  /** Every event id of the run, newest first. */
  ids: string[];
  type: string;
  summary: string;
  count: number;
  /** The run's earliest and latest `occurredAt`. */
  firstAt: string;
  lastAt: string;
  /** The newest event of the run: its detail is what a click opens. */
  newest: EventLogEntry;
}

/** Runs of consecutive equal events (same type, same summary) in the order given, which is newest first. */
export function groupEvents(events: readonly EventLogEntry[]): EventRun[] {
  const runs: EventRun[] = [];
  for (const event of events) {
    const summary = eventSummary(event);
    const run = runs.at(-1);
    if (run?.type === event.type && run.summary === summary) {
      run.count += 1;
      run.key = event.id;
      run.ids.push(event.id);
      run.firstAt = event.occurredAt;
    } else {
      runs.push({ key: event.id, ids: [event.id], type: event.type, summary, count: 1, firstAt: event.occurredAt, lastAt: event.occurredAt, newest: event });
    }
  }
  return runs;
}

/** What makes two runs "the same line" once every event of one has slid out of the window: type and summary. */
const signatureOf = (run: Pick<EventRun, "type" | "summary">): string => `${run.type}\u0000${run.summary}`;

/** The opened lines as event id → signature of its run, so a line can be found again after its event has left the window. */
export type Opened = ReadonlyMap<string, string>;

/** The entry that remembers a run as opened. */
export const openedEntry = (run: EventRun): [string, string] => [run.newest.id, signatureOf(run)];

/**
 * The ids in `opened` that keep each run open. A run is open while one of its own events is opened; an opened event that
 * has left the window (a flood of equal events pushes it out, 200 newer ones at a time) stays with the newest run of the
 * same type and summary, so the line the operator opened does not close on its own. Runs that are not open are absent.
 */
export function openedIds(runs: readonly EventRun[], opened: Opened): Map<EventRun, string[]> {
  const listed = new Set(runs.flatMap((run) => run.ids));
  const result = new Map<EventRun, string[]>();
  for (const run of runs) {
    const own = run.ids.filter((id) => opened.has(id));
    if (own.length > 0) result.set(run, own);
  }
  for (const [id, signature] of opened) {
    if (listed.has(id)) continue;
    const run = runs.find((candidate) => signatureOf(candidate) === signature);
    if (run) result.set(run, [...(result.get(run) ?? []), id]);
  }
  return result;
}
