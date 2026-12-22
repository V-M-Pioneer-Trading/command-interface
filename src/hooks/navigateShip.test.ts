import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fleetService } from "../api/fleetService";
import { navigateShip } from "./navigateShip";

let order: string[];
beforeEach(() => {
  order = [];
  vi.spyOn(fleetService, "orbit").mockImplementation(() => { order.push("orbit"); return Promise.resolve({} as never); });
  vi.spyOn(fleetService, "setFlightMode").mockImplementation((_s, mode) => { order.push(`mode ${mode}`); return Promise.resolve({} as never); });
  vi.spyOn(fleetService, "navigate").mockImplementation((_s, wp) => { order.push(`navigate ${wp}`); return Promise.resolve({} as never); });
});
afterEach(() => { vi.restoreAllMocks(); });

describe("navigateShip", () => {
  it("a docked ship with a picked mode: orbit, then the mode, then navigate", async () => {
    await navigateShip("S-1", "W", true, "tok", "BURN");
    expect(order).toEqual(["orbit", "mode BURN", "navigate W"]);
  });

  it("no mode given: today's calls, orbit and navigate", async () => {
    await navigateShip("S-1", "W", true, "tok");
    expect(order).toEqual(["orbit", "navigate W"]);
  });

  it("in orbit with no mode: navigate alone; with a mode: the mode, then navigate", async () => {
    await navigateShip("S-1", "W", false, "tok");
    expect(order).toEqual(["navigate W"]);
    order.length = 0;
    await navigateShip("S-1", "W", false, "tok", "DRIFT");
    expect(order).toEqual(["mode DRIFT", "navigate W"]);
  });

  it("a failed orbit sends no mode and no navigate; a failed mode sends no navigate", async () => {
    vi.mocked(fleetService.orbit).mockRejectedValueOnce(new Error("busy"));
    await expect(navigateShip("S-1", "W", true, "tok", "BURN")).rejects.toThrow("busy");
    expect(order).toEqual([]);
    vi.mocked(fleetService.setFlightMode).mockRejectedValueOnce(new Error("no mode"));
    await expect(navigateShip("S-1", "W", false, "tok", "BURN")).rejects.toThrow("no mode");
    expect(order).toEqual([]);
  });
});
