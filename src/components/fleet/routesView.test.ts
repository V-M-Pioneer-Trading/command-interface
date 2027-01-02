import { describe, expect, it } from "vitest";
import type { ShipTask } from "../../api/automationService";
import { routeRow } from "../../testing/earnings";
import { countedHours, durationWords, rowKey, rowWords, shipsByRow, sortedRows } from "./routesView";

const task = (shipSymbol: string, rest: Partial<ShipTask> = {}): ShipTask => ({
  shipSymbol,
  taskKind: "mining",
  phase: "EXTRACT",
  waitingUntil: null,
  survey: null,
  tradeSymbol: null,
  marketWaypoint: "X1-A-H1",
  asteroidWaypoint: "X1-A-B1",
  failureCount: 0,
  unrelatedFailureCount: 0,
  contractId: null,
  destinationWaypoint: null,
  unitsDelivered: 0,
  cycleId: "c",
  cycleStartedAt: null,
  manual: false,
  pinnedKind: null,
  unable: [],
  ...rest,
}) as ShipTask;

const mining = (to: string | null, net: number | null) => routeRow({ kind: "mining", from: "X1-A-B1", to }, net);

describe("sortedRows", () => {
  it("is best first, then the rows that are no route, By hand last", () => {
    const rows = [
      routeRow({ row: "by-hand" }, 99_999),
      routeRow({ row: "unattributed" }, 5_000),
      mining("X1-A-H1", null),
      mining("X1-A-H2", -10),
      routeRow({ row: "not-named", kind: "mining" }, 8_000),
      mining("X1-A-H3", 700),
    ];
    expect(sortedRows(rows).map((r) => [r.row, r.to])).toEqual([
      ["route", "X1-A-H3"],
      ["route", "X1-A-H2"],
      ["route", "X1-A-H1"],
      ["not-named", null],
      ["unattributed", null],
      ["by-hand", null],
    ]);
  });
});

describe("shipsByRow", () => {
  it("matches a siphon ship like a mining one and a construction ship by seller, site and good", () => {
    const rows = [
      routeRow({ kind: "siphon", from: "X1-A-G1", to: "X1-A-H1" }, 1),
      routeRow({ kind: "construction", from: "X1-A-H1", to: "X1-A-I1", good: "FAB_MATS" }, -1),
    ];
    const byRow = shipsByRow(rows, [
      task("S-1", { taskKind: "siphon", asteroidWaypoint: "X1-A-G1" }),
      task("S-2", { taskKind: "construction", destinationWaypoint: "X1-A-I1", tradeSymbol: "FAB_MATS" }),
    ]);
    expect(rows.map((r) => byRow.get(rowKey(r))?.map((s) => s.symbol))).toEqual([["S-1"], ["S-2"]]);
  });

  const rows = sortedRows([
    mining("X1-A-H1", 100),
    mining("X1-A-H2", 900),
    mining(null, 1),
    routeRow({ kind: "contract", from: "X1-A-H1", to: "X1-A-D1", good: "IRON_ORE" }, 50),
    routeRow({ kind: "scout", from: "X1-A" }, -5),
    routeRow({ row: "not-named", kind: "mining" }, 8_000),
  ]);
  const on = (tasks: ShipTask[]) => {
    const byRow = shipsByRow(rows, tasks);
    return rows.flatMap((r) => (byRow.get(rowKey(r)) ?? []).map((s) => `${r.kind ?? ""} ${r.to ?? "-"} ${s.symbol}${s.noMarket ? " no market" : ""}`));
  };

  it("matches from, to and good as the service books them", () => {
    expect(on([
      task("S-10"),
      task("S-2"),
      task("S-3", { taskKind: "contract", marketWaypoint: "X1-A-H1", destinationWaypoint: "X1-A-D1", tradeSymbol: "IRON_ORE", contractId: "k" }),
      task("S-4", { taskKind: "scout", marketWaypoint: null }),
      task("S-5", { taskKind: "contract", marketWaypoint: "X1-A-H1", destinationWaypoint: "X1-A-D1", tradeSymbol: "COPPER_ORE", contractId: "k" }),
    ])).toEqual(["mining X1-A-H1 S-2", "mining X1-A-H1 S-10", "contract X1-A-D1 S-3", "scout - S-4"]);
  });

  it("lists a mining ship with no market yet once, on the best row of its field", () => {
    expect(on([task("S-1", { marketWaypoint: null })])).toEqual(["mining X1-A-H2 S-1 no market"]);
  });

  it("lists neither a ship flown by hand nor an idle one, nor one whose field has no row", () => {
    expect(on([
      task("S-1", { manual: true }),
      task("S-2", { asteroidWaypoint: null }),
      task("S-3", { asteroidWaypoint: "X1-A-Z9", marketWaypoint: null }),
    ])).toEqual([]);
  });
});

describe("rowWords", () => {
  it.each([
    [routeRow({ kind: "mining", from: "X1-A-B1", to: "X1-A-H1", sold: ["IRON_ORE", "COPPER_ORE"] }, 1), "Mining", "X1-A-B1 → X1-A-H1", "Iron ore, copper ore"],
    [routeRow({ kind: "mining", from: "X1-A-B1" }, 1), "Mining", "X1-A-B1 → no market yet", "nothing sold yet"],
    [routeRow({ kind: "contract", from: "X1-A-H1", to: "X1-A-D1", good: "IRON_ORE" }, 1), "Contract", "X1-A-H1 → X1-A-D1", "Iron ore"],
    [routeRow({ kind: "scout", from: "X1-A" }, 1), "Scout", "Markets of X1-A", "prices"],
    [routeRow({ row: "not-named", kind: "contract" }, 1), "Contract", "Route not named", "work sent without its route"],
    [routeRow({ row: "by-hand" }, 1), "By hand", "Not a route", "your own trades and contract payments"],
    [routeRow({ row: "unattributed" }, 1), "Unattributed", "Not a route", "from before work was labelled"],
  ])("%#: %s", (row, work, path, goods) => {
    expect(rowWords(row)).toMatchObject({ work, path, goods });
  });
});

describe("countedHours", () => {
  const read = { countsSince: "2026-12-30T10:00:00Z", start: "2026-12-30T06:00:00Z", end: "2026-12-30T12:00:00Z" };
  it("runs from the later of the start and the ledger's start", () => {
    expect(countedHours(read)).toBe(2);
    expect(countedHours({ ...read, countsSince: "2026-12-30T01:00:00Z" })).toBe(6);
  });
  it("is null without a ledger or counted time", () => {
    expect(countedHours({ ...read, countsSince: null, start: null })).toBeNull();
    expect(countedHours({ ...read, countsSince: read.end })).toBeNull();
  });
});

describe("durationWords", () => {
  it.each([[45, "45 s"], [2_040, "34 min"], [6_600, "1 h 50 min"], [7_200, "2 h"], [null, "—"]])("%s → %s", (s, words) => {
    expect(durationWords(s)).toBe(words);
  });
});
