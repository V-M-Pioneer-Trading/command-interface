import { describe, expect, it } from "vitest";
import type { Ship } from "../../../api/agentService";
import { toolList } from ".";
import type { ShipFacts } from "./facts";

type Status = "DOCKED" | "IN_ORBIT" | "IN_TRANSIT";
const part = (symbol: string) => ({ symbol, name: symbol, description: symbol });
const ship = (status: Status, { scanner = false, refinery = false } = {}) =>
  ({
    symbol: "S-1",
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-A1", status, flightMode: "CRUISE" },
    cargo: { units: 5, capacity: 40, inventory: [] },
    modules: refinery ? [part("MODULE_ORE_REFINERY_I")] : [part("MODULE_CREW_QUARTERS_I")],
    mounts: scanner ? [part("MOUNT_SENSOR_ARRAY_I")] : [part("MOUNT_MINING_LASER_I")],
  }) as unknown as Ship;
const facts = (s: Ship, atMarket = false) => ({ ship: s, atMarket, destination: null }) as unknown as ShipFacts;
const rowOf = (tool: string, f: ShipFacts) => {
  const t = toolList.find((x) => x.tool === tool);
  if (!t) throw new Error(`no tool ${tool}`);
  return t.row(f);
};
const STATES: Status[] = ["DOCKED", "IN_ORBIT", "IN_TRANSIT"];

describe("the tool rows: dim only when no control of the tool can act in the ship's state (meta#396)", () => {
  it.each(["fly", "cargo", "parts"])("%s is never dim, in any nav status", (tool) => {
    for (const status of STATES) expect(rowOf(tool, facts(ship(status))).dim).toBeUndefined();
  });

  it("Cargo under way says the market needs a dock", () => {
    expect(rowOf("cargo", facts(ship("IN_TRANSIT"))).subtitle).toContain("Under way: market needs a dock");
  });

  it("Work docked and in orbit is never dim, with or without equipment", () => {
    for (const status of ["DOCKED", "IN_ORBIT"] as const) {
      expect(rowOf("work", facts(ship(status))).dim).toBeUndefined();
      expect(rowOf("work", facts(ship(status, { scanner: true, refinery: true }))).dim).toBeUndefined();
    }
  });

  it("Work under way with neither a scanner nor a refinery is dim, and the reason names both", () => {
    const r = rowOf("work", facts(ship("IN_TRANSIT")));
    expect(r.dim).toBe("Under way: needs a scanner or a refinery");
    expect(r.subtitle).toBe(r.dim);
  });

  it("Work under way with a scanner is not dim, and says scans work", () => {
    const r = rowOf("work", facts(ship("IN_TRANSIT", { scanner: true })));
    expect(r.dim).toBeUndefined();
    expect(r.subtitle).toBe("Under way: scans work, extracting needs orbit");
  });

  it("Work under way with only a refinery is not dim (Refine has no nav gate) and does not claim scans", () => {
    const r = rowOf("work", facts(ship("IN_TRANSIT", { refinery: true })));
    expect(r.dim).toBeUndefined();
    expect(r.subtitle).toBe("Under way: refining works, extracting needs orbit");
    expect(r.subtitle).not.toMatch(/scan/);
  });

  it("Work under way with both says both", () => {
    expect(rowOf("work", facts(ship("IN_TRANSIT", { scanner: true, refinery: true }))).subtitle).toBe("Under way: scans and refining work, extracting needs orbit");
  });
});
