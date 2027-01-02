import type { RoutesEarnings } from "../../api/agentService";
import type { ShipTask } from "../../api/automationService";
import { formatNumber } from "../../utils/formatNumber";
import { collator, kindOf, workKindLabel } from "./fleetView";

export type RouteRow = RoutesEarnings["rows"][number];

export const rowKey = (r: RouteRow): string => JSON.stringify([r.row, r.kind, r.from, r.to, r.good]);

/** Routes first, then the rows that are no route, "By hand" last. */
const RANK: Record<RouteRow["row"], number> = { route: 0, "not-named": 1, unattributed: 2, "by-hand": 3 };

/** Best first: by net, a row whose money was not read after every one that was. */
export function sortedRows(rows: readonly RouteRow[]): RouteRow[] {
  const net = (r: RouteRow) => r.money?.net ?? -Infinity;
  return [...rows].sort((a, b) => RANK[a.row] - RANK[b.row] || (net(a) === net(b) ? collator.compare(rowKey(a), rowKey(b)) : net(b) - net(a)));
}

export interface ShipOnRoute {
  symbol: string;
  /** A mining ship that has not chosen where to sell: listed on its field's best row, and said so. */
  noMarket: boolean;
}

/** The system of a waypoint symbol (`X1-A-H1` → `X1-A`); a system symbol stays itself. */
export const systemOf = (symbol: string): string => symbol.split("-").slice(0, 2).join("-");

/** From, to and good of a task's work, as automation-service names them when it books (its `src/workLabel.ts`, `labelOf`). */
function partsOf(task: ShipTask): [from: string | null, to: string | null, good: string | null] {
  switch (task.taskKind) {
    case "mining":
    case "siphon":
      return [task.asteroidWaypoint, task.marketWaypoint, null];
    case "contract":
    case "construction":
      return [task.marketWaypoint, task.destinationWaypoint, task.tradeSymbol];
    case "scout":
      return [task.asteroidWaypoint === null ? null : systemOf(task.asteroidWaypoint), null, null];
  }
}

/** The ships of each row, by `rowKey`; `rows` best first. A ship is on one row at most; manual and idle ships are on none. */
export function shipsByRow(rows: readonly RouteRow[], tasks: readonly ShipTask[]): ReadonlyMap<string, ShipOnRoute[]> {
  const ships = new Map<string, ShipOnRoute[]>();
  for (const task of [...tasks].sort((a, b) => collator.compare(a.shipSymbol, b.shipSymbol))) {
    const kind = kindOf(task);
    if (kind === "manual" || kind === "none") continue;
    const [from, to, good] = partsOf(task);
    const noMarket = (task.taskKind === "mining" || task.taskKind === "siphon") && to === null;
    const row = rows.find(
      (r) => r.row === "route" && r.kind === task.taskKind && r.from === from && (noMarket || (r.to === to && r.good === good)),
    );
    if (row === undefined) continue;
    const key = rowKey(row);
    ships.set(key, [...(ships.get(key) ?? []), { symbol: task.shipSymbol, noMarket }]);
  }
  return ships;
}

const goodWords = (symbol: string) => symbol.toLowerCase().replaceAll("_", " ");
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface RowWords {
  work: string;
  /** The `KindDot` kind. */
  dot: string;
  path: string;
  goods: string;
  /** The goods `goods` names, one per comma word; none where it names no good. */
  symbols?: readonly string[];
  /** For a row that is no route: what its money is. */
  what: string | null;
}

export function rowWords(r: RouteRow): RowWords {
  const work = r.kind === null ? "" : workKindLabel(r.kind);
  switch (r.row) {
    case "by-hand":
      return {
        work: "By hand", dot: "manual", path: "Not a route", goods: "your own trades and contract payments",
        what: "What you bought and sold yourself, contracts you accepted or fulfilled yourself, and chart rewards. It has no route, but it is part of the fleet's number.",
      };
    case "unattributed":
      return {
        work: "Unattributed", dot: "none", path: "Not a route", goods: "from before work was labelled",
        what: "Money from before the ledger labelled work. Whether the autopilot or a hand made it is not known. It is part of the fleet's number.",
      };
    case "not-named":
      return {
        work, dot: r.kind ?? "unknown", path: "Route not named", goods: "work sent without its route",
        what: `${work} work that was sent without saying its route. It is part of the fleet's number.`,
      };
    case "route": {
      const sold = r.sold.length > 0 ? r.sold.map(goodWords).join(", ") : null;
      const good = r.good === null ? sold : goodWords(r.good);
      const scout = r.kind === "scout";
      return {
        work,
        dot: r.kind ?? "unknown",
        path: scout ? `Markets of ${r.from ?? "?"}` : `${r.from ?? "?"} → ${r.to ?? (r.kind === "mining" ? "no market yet" : "?")}`,
        goods: scout ? "prices" : good === null ? "nothing sold yet" : sentence(good),
        ...(!scout && good !== null && { symbols: r.good === null ? r.sold : [r.good] }),
        what: null,
      };
    }
  }
}

/** The time the per-hour numbers are divided by, as the service does: from the later of the window's start and the ledger's to the end. */
export function countedHours(read: Pick<RoutesEarnings, "countsSince" | "start" | "end">): number | null {
  if (read.countsSince === null) return null;
  const from = Math.max(Date.parse(read.countsSince), read.start === null ? -Infinity : Date.parse(read.start));
  const hours = (Date.parse(read.end) - from) / 3_600_000;
  return hours > 0 ? hours : null;
}

/** Whole credits as agent-service rounds them (halves away from zero), and never -0. */
export const roundCredits = (value: number): number => Math.sign(value) * Math.round(Math.abs(value)) || 0;

export function durationWords(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 60) return `${String(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${String(minutes)} min`;
  const rest = minutes % 60;
  return `${String(Math.floor(minutes / 60))} h${rest === 0 ? "" : ` ${String(rest)} min`}`;
}

export const creditsPerHour = (value: number | null) => (value === null ? "—" : `${formatNumber(value)} cr/h`);

/** The colour class of a net: a loss red, a gain green, zero or unknown plain. */
export const netClass = (value: number | null) =>
  value === null || value === 0 ? "" : value < 0 ? "lcars-routes__net--loss" : "lcars-routes__net--gain";
