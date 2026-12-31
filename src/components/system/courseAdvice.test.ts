import { describe, expect, it } from "vitest";
import { flightOptions, startingMode } from "../ship/flightModes";
import { courseAdvice, type FuelPlaces } from "./courseAdvice";

const DOCKED: FuelPlaces = { here: "E50", docked: true, hasMarket: true, sells: true, nearest: { symbol: "B6", distance: 64 } };
/** The sentence for a Cruise ship with a 400 tank at a docked fuel seller, unless said otherwise. */
const advice = (distance: number, current: number, places: Partial<FuelPlaces> = {}) => {
  const tank = { current, capacity: 400 };
  const options = flightOptions(distance, tank);
  return courseAdvice({ to: "A1", own: "CRUISE", options, start: startingMode("CRUISE", options), tank, places: { ...DOCKED, ...places } });
};
const DRIFTS = "Cruise is the ship's mode, but the tank is 139 short. Drift reaches A1 on 1 fuel and takes longer.";
const TOO_LONG = "The way is longer than the tank in Cruise: even a full tank is 139 short.";

describe("courseAdvice: fuel is named only when a full tank would reach", () => {
  it.each([
    ["docked at a seller", {}],
    ["in orbit at a seller", { docked: false }],
    ["where no fuel is sold", { sells: false }],
    ["at a market not read", { sells: undefined }],
  ])("a full tank and a longer way: says so and names no fuel (%s)", (_where, places) => {
    expect(advice(539, 400, places)).toBe(`${DRIFTS} ${TOO_LONG}`);
  });

  it("a part-full tank that no refuel fixes: says the way is longer than the tank", () => {
    expect(advice(539, 300)).toBe(`Cruise is the ship's mode, but the tank is 239 short. Drift reaches A1 on 1 fuel and takes longer. ${TOO_LONG}`);
  });

  it("a part-full tank that a refuel fixes: says to refuel", () => {
    expect(advice(339, 329)).toBe("Cruise is the ship's mode, but the tank is 10 short. Drift reaches A1 on 1 fuel and takes longer. Refuel here to fly in Cruise.");
  });

  it("an empty tank on a longer way: refuelling still helps, for Drift", () => {
    expect(advice(539, 0)).toBe("The tank is empty. The way is longer than the tank in Cruise: even a full tank is 139 short. Refuel here to fly in Drift.");
  });
});
