import type { Ship } from "../../api/agentService";
import type { ShipEvaluation, UnableKind, TaskKind } from "../../api/automationService";
import type { TaskRead } from "../../hooks/queries";
import { parkedWaypoint } from "../../map/shipCrowds";
import { statusWhere } from "../common/statusWords";

export type { TaskRead };

export type { TaskKind };

/** What a ship is doing, as the Fleet section groups it: a task kind, no task, or "automation-service did not answer". */
export type WorkKind = TaskKind | "manual" | "none" | "unknown";

/** The fixed order of the kinds in the filter; a kind with no ships is left out. */
export const WORK_KINDS: readonly { value: WorkKind; label: string }[] = [
  { value: "mining", label: "Mining" },
  { value: "siphon", label: "Siphoning" },
  { value: "contract", label: "Contract" },
  { value: "scout", label: "Scout" },
  { value: "construction", label: "Construction" },
  { value: "manual", label: "Manual" },
  { value: "none", label: "Idle pool" },
  { value: "unknown", label: "Task unknown" },
];

export const workKindLabel = (kind: string): string => WORK_KINDS.find((k) => k.value === kind)?.label ?? kind;

/** The fleet-wide count of one kind or system, 0 when it has no ship. */
export const countOf = <T>(counts: readonly Count<T>[], value: T): number => counts.find((c) => c.value === value)?.count ?? 0;

/** The "All" block of a filter; no system symbol is called this. */
export const ALL = "all";

export interface Chosen {
  kind: WorkKind | typeof ALL;
  system: string;
  /** A waypoint symbol: only ships docked or in orbit there (the System map's crowd list links to it), always applied. */
  waypoint: string;
}

export interface Gauge {
  current: number;
  capacity: number;
  /** 0 to 1, or `null` when the capacity is 0 (a probe has no tank): there is no fraction to draw. */
  fraction: number | null;
}

export interface FleetRow {
  symbol: string;
  where: string;
  status: string;
  kind: WorkKind;
  /** The kind of work the operator pinned the ship to (meta#192), or null; kept in manual control too. */
  pinnedKind: TaskKind | null;
  /** What the ship cannot do (meta#355); read only for a pinned ship, else empty. */
  unable: readonly UnableKind[];
  /** Lower case words ("travel to asteroid"), `null` without a task. */
  phase: string | null;
  /** Failures in a row; a value not above 0 (NaN too) is none. */
  failures: number;
  fuel: Gauge;
  cargo: Gauge;
}

export interface Count<T> {
  value: T;
  count: number;
}

export interface FleetView {
  total: number;
  /** After the three filters (AND), no-task ships first. */
  rows: FleetRow[];
  /** Fleet-wide, only kinds with ships, in `WORK_KINDS` order. */
  kinds: Count<WorkKind>[];
  /** Fleet-wide, only systems with ships, in symbol order. */
  systems: Count<string>[];
  /** The kind and system actually applied: a chosen value with no ships fleet-wide is applied as All (the caller keeps the choice). */
  kind: WorkKind | typeof ALL;
  system: string;
  waypoint: string;
  /** Ships docked or in orbit at `waypoint`, fleet-wide (0 for All). */
  waypointShips: number;
}

/** Symbols sort by number, so SHIP-2 comes before SHIP-10. */
export const collator = new Intl.Collator("en", { numeric: true });

/**
 * The phases whose name alone does not say what happens: a contract ship first sells what else it carries (meta#452).
 * Keyed by text, so a service that never sends them changes nothing.
 */
const PHASE_WORDS: ReadonlyMap<string, string> = new Map([
  ["CONTRACT_TRAVEL_TO_SELL", "flying to sell its cargo"],
  ["CONTRACT_SELL", "selling its cargo"],
  ["CONSTRUCTION_TRAVEL_TO_MARKET", "going to buy"],
  ["CONSTRUCTION_BUY", "buying"],
  ["CONSTRUCTION_TRAVEL_TO_SITE", "going to the site"],
  ["CONSTRUCTION_SUPPLY", "supplying"],
]);

/** A phase in words; one this screen does not know reads as its name. */
export const phaseWords = (phase: string): string => PHASE_WORDS.get(phase) ?? phase.toLowerCase().replaceAll("_", " ");

/** The phase words of a task read ("going to market"), or `null` when it has none: no read, a manual ship (the kind says it) or an idle row. */
export function phaseOf(read: TaskRead): string | null {
  return read && kindOf(read) !== "manual" && kindOf(read) !== "none" ? phaseWords(read.phase) : null;
}

/**
 * What a ship's task read says it is doing. A read that did not answer is "unknown", never "none" (idle pool). A manual
 * ship is "manual" whatever its row holds (the row is the one a take upserted, or the one it had). An idle row (no
 * asteroid, no contract: automation-service keeps rows and never deletes them) is "none", the idle pool.
 */
export function kindOf(read: TaskRead): WorkKind {
  if (read === undefined) return "unknown";
  if (read === null) return "none";
  if (read.manual) return "manual";
  return read.asteroidWaypoint === null && read.contractId === null ? "none" : read.taskKind;
}

/**
 * How often a ship's task failed in a row, the sum the autopilot's own check uses; 0 without a read or a row. A read
 * without the two fields sums to NaN, so compare with `> 0`. The one rule of the Fleet section and the Activity tab.
 */
export const failureCountOf = (read: TaskRead): number => (read ? read.failureCount + read.unrelatedFailureCount : 0);

export const failureWords = (count: number): string => `failed ${String(count)}× in a row`;

/** The pin of a task read, null without a read or a row. */
export const pinnedKindOf = (read: TaskRead): TaskKind | null => read?.pinnedKind ?? null;

/**
 * The words of a pin mark, the one phrase of the Fleet ship card, the ship panel's and Ship screen's PinMark, the Autopilot Status card and the Replan
 * dialog's Evaluate row (meta#355). A pinned kind the ship cannot do says why, in the Evaluate row's words; a manual ship
 * says the pin waits for the way back.
 */
export const pinWords = (kind: TaskKind, manual: boolean, unable: readonly UnableKind[]): string => {
  const why = unable.find((u) => u.kind === kind);
  const head = why === undefined ? `Pinned to ${workKindLabel(kind)}` : `Pinned to ${workKindLabel(kind).toLowerCase()}, ${why.reason}`;
  return `${head}${manual ? " (applies after back to autopilot)" : ""}`;
};

function gauge(current: number, capacity: number): Gauge {
  return { current, capacity, fraction: capacity > 0 ? Math.min(1, Math.max(0, current / capacity)) : null };
}

/** Where a ship is: its waypoint, or "→ DEST" while it is under way. */
export function whereOf(ship: Ship): string {
  return ship.nav.status === "IN_TRANSIT" ? `→ ${ship.nav.route.destination.symbol}` : ship.nav.waypointSymbol;
}

/** Where a ship is as a sentence ("Docked at X", "Under way to Y"): the ship cards' line. */
export function whereSentence(ship: Ship): string {
  const place = ship.nav.status === "IN_TRANSIT" ? ship.nav.route.destination.symbol : ship.nav.waypointSymbol;
  return `${statusWhere(ship.nav.status)} ${place}`;
}

function toRow(ship: Ship, read: TaskRead): FleetRow {
  return {
    symbol: ship.symbol,
    where: whereOf(ship),
    status: ship.nav.status,
    kind: kindOf(read),
    pinnedKind: pinnedKindOf(read),
    unable: read?.pinnedKind ? read.unable : [],
    phase: phaseOf(read),
    failures: failureCountOf(read),
    fuel: gauge(ship.fuel.current, ship.fuel.capacity),
    cargo: gauge(ship.cargo.units, ship.cargo.capacity),
  };
}

/**
 * Everything the Fleet section shows, from the ships, each ship's task read and the chosen filters. Counts are
 * fleet-wide, so a block's number is what it shows when chosen alone. The three filters are joined (AND): an empty
 * AND is "no rows", not a fallback. Only a chosen kind or system with no ship anywhere in the fleet is applied as All;
 * a chosen waypoint is always applied (the System map links to it, so the place may have emptied since).
 */
export function fleetView(ships: readonly Ship[], tasks: ReadonlyMap<string, TaskRead>, chosen: Chosen): FleetView {
  const all = ships.map((ship) => toRow(ship, tasks.get(ship.symbol)));
  const placeOf = new Map(ships.map((ship) => [ship.symbol, parkedWaypoint(ship) ?? null]));
  const systemOf = new Map(ships.map((ship) => [ship.symbol, ship.nav.systemSymbol]));

  const kinds = WORK_KINDS.map(({ value }) => ({ value, count: all.filter((r) => r.kind === value).length })).filter(
    (k) => k.count > 0,
  );
  const systemCounts = new Map<string, number>();
  for (const system of systemOf.values()) systemCounts.set(system, (systemCounts.get(system) ?? 0) + 1);
  const systems = [...systemCounts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => collator.compare(a.value, b.value));

  const kind = kinds.some((k) => k.value === chosen.kind) ? chosen.kind : ALL;
  const system = systemCounts.has(chosen.system) ? chosen.system : ALL;

  // Unlike kind and system, a chosen waypoint is always applied: a link to a place nobody is at any more shows an empty list, not the fleet.
  const waypoint = chosen.waypoint;

  const rows = all
    .filter(
      (r) =>
        (kind === ALL || r.kind === kind) &&
        (system === ALL || systemOf.get(r.symbol) === system) &&
        (waypoint === ALL || placeOf.get(r.symbol) === waypoint),
    )
    .sort((a, b) => Number(b.kind === "none") - Number(a.kind === "none") || collator.compare(a.symbol, b.symbol));

  return { total: ships.length, rows, kinds, systems, kind, system, waypoint, waypointShips: [...placeOf.values()].filter((p) => p === waypoint).length };
}

/** Why an evaluation has no options for a ship. */
export const STATUS_WORDS: Record<Exclude<ShipEvaluation["status"], "evaluated">, string> = {
  manual: "In manual control, not evaluated",
  "unknown-ship": "Not in the stored copy",
  "system-not-charted": "No map of this system yet",
};
