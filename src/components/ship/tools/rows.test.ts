import { describe, expect, it } from "vitest";
import type { Ship } from "../../../api/agentService";
import { toolList } from ".";
import type { ShipFacts } from "./facts";
import type { Job, Work } from "./useWork";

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
const job = (phrase: string, reason?: string) => ({ phrase, reason }) as unknown as Job;
const workOf = (ready: string[], firstReason = "Orbit to extract"): Work => {
  const possible = ready.map((p) => job(p));
  return { jobs: [job("mine", firstReason), ...possible], possible } as unknown as Work;
};
const rowOf = (tool: string, f: ShipFacts, work: Work = workOf([])) => {
  const t = toolList.find((x) => x.tool === tool);
  if (!t) throw new Error(`no tool ${tool}`);
  return t.row(f, work);
};
const STATES: Status[] = ["DOCKED", "IN_ORBIT", "IN_TRANSIT"];

describe("the tool rows: dim only when no control of the tool can act in the ship's state (meta#396)", () => {
  it.each(["fly", "cargo", "parts"])("%s is never dim, in any nav status", (tool) => {
    for (const status of STATES) expect(rowOf(tool, facts(ship(status))).dim).toBeUndefined();
  });

  it("Cargo under way says the market needs a dock", () => {
    expect(rowOf("cargo", facts(ship("IN_TRANSIT"))).subtitle).toContain("Under way: market needs a dock");
  });

  it("Work is never dim, in any nav status, with any equipment (meta#398: the tool always opens, its card holds the fixes)", () => {
    for (const status of STATES) {
      expect(rowOf("work", facts(ship(status))).dim).toBeUndefined();
      expect(rowOf("work", facts(ship(status, { scanner: true, refinery: true }))).dim).toBeUndefined();
    }
  });

  it("the Work subtitle counts the possible jobs and names them", () => {
    expect(rowOf("work", facts(ship("IN_ORBIT")), workOf(["negotiate a contract"], "x")).subtitle).toBe("1 possible here: negotiate a contract");
    expect(rowOf("work", facts(ship("IN_ORBIT")), workOf(["mine", "survey"])).subtitle).toBe("2 possible here: mine, survey");
  });

  it("with no job possible the subtitle gives the first reason of the first job", () => {
    expect(rowOf("work", facts(ship("DOCKED")), workOf([], "Orbit to extract")).subtitle).toBe("none possible here: Orbit to extract");
  });
});
