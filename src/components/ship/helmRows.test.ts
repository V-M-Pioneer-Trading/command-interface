import { describe, expect, it } from "vitest";
import { helmRows, typeCounts, type HelmWaypoint } from "./helmRows";

const wp = (symbol: string, type: string, x: number, y: number, traits: string[] = []): HelmWaypoint => ({
  symbol,
  type,
  x,
  y,
  traits: traits.map((t) => ({ symbol: t })),
});

const SYSTEM = [
  wp("X1-A-A10", "MOON", 0, 0),
  wp("X1-A-A2", "PLANET", 3, 4, ["MARKETPLACE"]),
  wp("X1-A-A1", "PLANET", 0, 0, ["MARKETPLACE", "SHIPYARD"]),
  wp("X1-A-B1", "ASTEROID", 10, 10),
];

describe("helmRows", () => {
  it("sorts in natural order, so A2 comes before A10", () => {
    expect(helmRows(SYSTEM, "X1-A-A1", true).map((r) => r.symbol)).toEqual(["X1-A-A1", "X1-A-A2", "X1-A-A10", "X1-A-B1"]);
  });

  it("measures the real distance from the ship's waypoint, rounded", () => {
    const rows = helmRows(SYSTEM, "X1-A-A1", true);
    expect(rows.map((r) => r.distance)).toEqual([0, 5, 0, 14]);
  });

  it("marks the from-waypoint as here, and a market and a shipyard by trait", () => {
    const [here, a2, a10] = helmRows(SYSTEM, "X1-A-A1", true);
    expect(here).toMatchObject({ here: true, market: true, shipyard: true });
    expect(a2).toMatchObject({ here: false, market: true, shipyard: false });
    expect(a10).toMatchObject({ here: false, market: false, shipyard: false });
  });

  it("marks no row as here while the ship is not at the from-waypoint, and still measures from it", () => {
    const rows = helmRows(SYSTEM, "X1-A-A1", false);
    expect(rows.some((r) => r.here)).toBe(false);
    expect(rows.map((r) => r.distance)).toEqual([0, 5, 0, 14]);
  });

  it("gives every row a null distance while the from-waypoint is not in the list", () => {
    const rows = helmRows(SYSTEM, "X1-Z-Z9", true);
    expect(rows.every((r) => r.distance === null && !r.here)).toBe(true);
  });

  it("is empty for no waypoints", () => {
    expect(helmRows([], "X1-A-A1", true)).toEqual([]);
  });
});

describe("typeCounts", () => {
  it("counts each present type, alphabetically", () => {
    expect(typeCounts(helmRows(SYSTEM, "X1-A-A1", true))).toEqual([
      { type: "ASTEROID", count: 1 },
      { type: "MOON", count: 1 },
      { type: "PLANET", count: 2 },
    ]);
  });
});
