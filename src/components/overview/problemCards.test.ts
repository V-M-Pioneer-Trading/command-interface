import { describe, expect, it } from "vitest";
import type { Ship } from "../../api/agentService";
import type { Anomaly } from "../../api/automationService";
import { WHOLE_FLEET, groupProblems } from "../autopilot/openProblems";
import { problemCards } from "./problemCards";

let n = 0;
const row = (dedupeKey: string, detectedAt: string, detail: Anomaly["detail"] = {}, type = "x"): Anomaly =>
  ({ id: String(++n), type: type as Anomaly["type"], dedupeKey, detectedAt, detail, deliveredAt: null, deliveryAttempts: 0, acknowledgement: null });
const ship = (symbol: string, over: { status?: string; waypoint?: string; destination?: string } = {}) =>
  ({
    symbol,
    nav: {
      systemSymbol: "X1-A",
      waypointSymbol: over.waypoint ?? "X1-A-C3",
      status: over.status ?? "IN_ORBIT",
      route: { destination: { symbol: over.destination ?? "X1-A-D4" } },
    },
  }) as Ship;

const cards = (rows: Anomaly[], ships: Ship[] = []) => problemCards(groupProblems(rows), ships);

describe("problemCards", () => {
  it("makes one card per key: a ship key with two rows and a fleet-wide key (criterion 11)", () => {
    const result = cards(
      [
        row("ship-1", "2026-12-10T10:00:00Z", { shipSymbol: "S-1", reason: "stuck" }, "consecutive_failures"),
        row("ship-1", "2026-12-10T09:00:00Z", { shipSymbol: "S-1" }, "consecutive_failures"),
        row("fleet", "2026-12-10T08:00:00Z", {}, "earnings_stalled"),
      ],
      [ship("S-1")],
    );
    expect(result).toEqual([
      {
        dedupeKey: "ship-1",
        title: "Consecutive failures",
        sentence: null,
        detail: { shipSymbol: "S-1", reason: "stuck" },
        where: "S-1 · X1-A-C3",
        since: "2026-12-10T09:00:00Z",
        shipSymbol: "S-1",
        waypointSymbol: null,
      },
      {
        dedupeKey: "fleet",
        title: "Earnings stalled",
        sentence: null,
        detail: null,
        where: WHOLE_FLEET,
        since: "2026-12-10T08:00:00Z",
        shipSymbol: null,
        waypointSymbol: null,
      },
    ]);
  });

  it("puts a ship in transit as '→ destination'", () => {
    const [card] = cards([row("a", "2026-12-10T10:00:00Z", { shipSymbol: "S-1" })], [ship("S-1", { status: "IN_TRANSIT" })]);
    expect(card?.where).toBe("S-1 · → X1-A-D4");
  });

  it("names the symbol alone when the ship is not in the ships read, and and still names it", () => {
    const [card] = cards([row("a", "2026-12-10T10:00:00Z", { shipSymbol: "GONE-1" })], [ship("S-1")]);
    expect(card).toMatchObject({ where: "GONE-1", shipSymbol: "GONE-1" });
  });

  it("names the market waypoint, which the card picks (no ship)", () => {
    const [card] = cards([row("a", "2026-12-10T10:00:00Z", { market: "X1-A-M5" })]);
    expect(card).toMatchObject({ where: "X1-A-M5", shipSymbol: null, waypointSymbol: "X1-A-M5" });
  });

  it("lets a ship win over a market when the detail names both", () => {
    const [card] = cards([row("a", "2026-12-10T10:00:00Z", { shipSymbol: "S-1", market: "X1-A-M5" })], [ship("S-1")]);
    expect(card).toMatchObject({ where: "S-1 · X1-A-C3", shipSymbol: "S-1", waypointSymbol: null });
  });

  it("invents no ship from a shipSymbol that is not a string, or is empty", () => {
    const result = cards([
      row("a", "2026-12-10T12:00:00Z", { shipSymbol: 7 }),
      row("b", "2026-12-10T11:00:00Z", { shipSymbol: { symbol: "S-1" } }),
      row("c", "2026-12-10T10:00:00Z", { shipSymbol: "" }),
    ]);
    expect(result.map((c) => [c.where, c.shipSymbol, c.waypointSymbol])).toEqual([[WHOLE_FLEET, null, null], [WHOLE_FLEET, null, null], [WHOLE_FLEET, null, null]]);
  });

  it("keeps the newest problem first and is empty for none", () => {
    expect(cards([row("old", "2026-12-10T08:00:00Z"), row("new", "2026-12-10T12:00:00Z")]).map((c) => c.dedupeKey)).toEqual(["new", "old"]);
    expect(cards([])).toEqual([]);
  });
});
