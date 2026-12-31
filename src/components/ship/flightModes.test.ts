import { describe, expect, it } from "vitest";
import { flightOptions, flyAction, startingMode } from "./flightModes";

const byMode = (distance: number | null, fuel: number, capacity = 400) =>
  Object.fromEntries(flightOptions(distance, { current: fuel, capacity }).map((o) => [o.mode, o]));

describe("flightOptions: the fuel rule automation-service plans with", () => {
  it("339 units on 329 fuel: Cruise and Stealth 10 short, Burn 349 short, Drift reaches", () => {
    const options = byMode(339, 329);
    expect(options.CRUISE).toEqual({ mode: "CRUISE", fuel: 339, short: 10 });
    expect(options.STEALTH).toEqual({ mode: "STEALTH", fuel: 339, short: 10 });
    expect(options.BURN).toEqual({ mode: "BURN", fuel: 678, short: 349 });
    expect(options.DRIFT).toEqual({ mode: "DRIFT", fuel: 1, short: 0 });
  });

  it("costs at least 1 for a course of 0 units, and Burn twice that", () => {
    const options = byMode(0, 5);
    expect([options.DRIFT?.fuel, options.STEALTH?.fuel, options.CRUISE?.fuel, options.BURN?.fuel]).toEqual([1, 1, 1, 2]);
  });

  it("a ship with no tank flies every mode for nothing", () => {
    expect(flightOptions(339, { current: 0, capacity: 0 }).every((o) => o.fuel === 0 && o.short === 0)).toBe(true);
  });

  it("says nothing about fuel while the distance is not known", () => {
    expect(flightOptions(null, { current: 5, capacity: 10 }).every((o) => o.fuel === null && o.short === null)).toBe(true);
  });
});

describe("startingMode", () => {
  it("is the ship's own mode when it reaches", () => {
    expect(startingMode("CRUISE", flightOptions(100, { current: 400, capacity: 400 }))).toBe("CRUISE");
    expect(startingMode("DRIFT", flightOptions(100, { current: 400, capacity: 400 }))).toBe("DRIFT");
  });

  it("else the fastest that reaches: Burn, Cruise, Stealth, Drift", () => {
    expect(startingMode("DRIFT", flightOptions(100, { current: 400, capacity: 400 }))).toBe("DRIFT");
    expect(startingMode("", flightOptions(100, { current: 400, capacity: 400 }))).toBe("BURN");
    expect(startingMode("BURN", flightOptions(100, { current: 150, capacity: 400 }))).toBe("CRUISE");
    expect(startingMode("CRUISE", flightOptions(339, { current: 329, capacity: 400 }))).toBe("DRIFT");
  });

  it("is none when no mode reaches", () => {
    expect(startingMode("CRUISE", flightOptions(10, { current: 0, capacity: 400 }))).toBeNull();
  });

  it("is the own mode while the distance is not known", () => {
    expect(startingMode("STEALTH", flightOptions(null, { current: 0, capacity: 400 }))).toBe("STEALTH");
  });
});

describe("flyAction: what Fly there sends, on the Fly tool and on the map's ship panel", () => {
  const nav = { status: "DOCKED", flightMode: "CRUISE" };
  it("orbits first when docked and sends the mode only when it is not the ship's own", () => {
    expect(flyAction(nav, "X-A", null)).toEqual({ kind: "navigate", waypointSymbol: "X-A", orbitFirst: true });
    expect(flyAction(nav, "X-A", "CRUISE")).toEqual({ kind: "navigate", waypointSymbol: "X-A", orbitFirst: true });
    expect(flyAction({ ...nav, status: "IN_ORBIT" }, "X-A", "DRIFT")).toEqual({ kind: "navigate", waypointSymbol: "X-A", orbitFirst: false, flightMode: "DRIFT" });
  });
});
