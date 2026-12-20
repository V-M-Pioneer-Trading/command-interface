import { describe, expect, it } from "vitest";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import {
  ALREADY_CHARTED,
  HAND_COOLING_REASON,
  EMPTY_HOLD_TO_REFINE,
  IN_TRANSIT_TO_CHART,
  NOT_DOCKED_AT_YARD,
  NOT_IN_ORBIT_TO_SIPHON,
  NO_GAS_PROCESSOR,
  NO_SHIPYARD_HERE,
  handDrawn,
  handReason,
  type HandKind,
} from "./handActions";

const ship = (over: { status?: string; mounts?: string[]; modules?: string[]; units?: number } = {}): Ship =>
  ({
    symbol: "S-1",
    nav: { status: over.status ?? "IN_ORBIT" },
    mounts: (over.mounts ?? []).map((symbol) => ({ symbol })),
    modules: (over.modules ?? []).map((symbol) => ({ symbol })),
    cargo: { units: over.units ?? 5 },
  }) as unknown as Ship;
const wp = (traits: string[], extra: object = {}): Waypoint => ({ symbol: "W", type: "PLANET", x: 0, y: 0, traits: traits.map((symbol) => ({ symbol })), ...extra });
const base = { blocked: null, cooling: false, here: undefined };
const reason = (kind: HandKind, s: Ship, over: Partial<Parameters<typeof handReason>[1]> = {}) => handReason(kind, { ...base, ship: s, ...over });

describe("handDrawn: only what can apply in principle", () => {
  it("siphon needs a gas siphon mount, refine a refinery module, the scans a sensor array; chart, repair and scrap are always drawn", () => {
    const bare = ship();
    expect(["siphon", "refine", "scanSystems", "scanWaypoints", "scanShips"].map((k) => handDrawn(k as HandKind, bare))).toEqual([false, false, false, false, false]);
    expect(["chart", "repair", "scrap"].map((k) => handDrawn(k as HandKind, bare))).toEqual([true, true, true]);
    expect(handDrawn("siphon", ship({ mounts: ["MOUNT_GAS_SIPHON_II"] }))).toBe(true);
    for (const m of ["MODULE_MICRO_REFINERY_I", "MODULE_ORE_REFINERY_I", "MODULE_FUEL_REFINERY_I"]) expect(handDrawn("refine", ship({ modules: [m] }))).toBe(true);
    expect(handDrawn("scanShips", ship({ mounts: ["MOUNT_SENSOR_ARRAY_III"] }))).toBe(true);
    expect(handDrawn("scanSystems", ship({ mounts: ["MOUNT_GAS_SIPHON_I"] }))).toBe(false);
  });
});

describe("handReason: first match wins, stored data only", () => {
  it("the hand-control reason leads every kind", () => {
    for (const k of ["siphon", "refine", "scanSystems", "scanWaypoints", "scanShips", "chart", "repair", "scrap"] as const) {
      expect(reason(k, ship(), { blocked: "On autopilot. Take manual control first", cooling: true })).toBe("On autopilot. Take manual control first");
    }
  });

  it("siphon: not in orbit, then cooling, then no gas processor", () => {
    const withProc = ship({ modules: ["MODULE_GAS_PROCESSOR_I"] });
    expect(reason("siphon", ship({ status: "DOCKED", modules: ["MODULE_GAS_PROCESSOR_I"] }), { cooling: true })).toBe(NOT_IN_ORBIT_TO_SIPHON);
    expect(reason("siphon", withProc, { cooling: true })).toBe(HAND_COOLING_REASON);
    expect(reason("siphon", ship())).toBe(NO_GAS_PROCESSOR);
    expect(reason("siphon", withProc)).toBeUndefined();
    // No waypoint-type rule: the game decides.
    expect(reason("siphon", withProc, { here: wp([], { type: "ASTEROID" }) })).toBeUndefined();
  });

  it("refine: cooling, then an empty hold; anything else is enabled", () => {
    expect(reason("refine", ship(), { cooling: true })).toBe(HAND_COOLING_REASON);
    expect(reason("refine", ship({ units: 0 }))).toBe(EMPTY_HOLD_TO_REFINE);
    expect(reason("refine", ship({ units: 1 }))).toBeUndefined();
  });

  it("scans: cooling only", () => {
    for (const k of ["scanSystems", "scanWaypoints", "scanShips"] as const) {
      expect(reason(k, ship({ status: "DOCKED" }), { cooling: true })).toBe(HAND_COOLING_REASON);
      expect(reason(k, ship({ status: "IN_TRANSIT" }))).toBeUndefined();
    }
  });

  it("chart: in transit, or a stored row with a chart object; trait absence never counts", () => {
    expect(reason("chart", ship({ status: "IN_TRANSIT" }))).toBe(IN_TRANSIT_TO_CHART);
    expect(reason("chart", ship(), { here: wp([], { chart: { waypointSymbol: "W" } }) })).toBe(ALREADY_CHARTED);
    expect(reason("chart", ship(), { here: wp([]) })).toBeUndefined();
    expect(reason("chart", ship(), { here: wp(["UNCHARTED"]) })).toBeUndefined();
    expect(reason("chart", ship(), { here: wp([], { chart: null }) })).toBeUndefined();
  });

  it("repair and scrap: not docked, then a charted row with no shipyard; unknown or uncharted is enabled", () => {
    for (const k of ["repair", "scrap"] as const) {
      expect(reason(k, ship())).toBe(NOT_DOCKED_AT_YARD);
      const docked = ship({ status: "DOCKED" });
      expect(reason(k, docked, { here: wp(["MARKETPLACE"]) })).toBe(NO_SHIPYARD_HERE);
      expect(reason(k, docked, { here: wp(["SHIPYARD"]) })).toBeUndefined();
      expect(reason(k, docked, { here: wp(["UNCHARTED"]) })).toBeUndefined();
      expect(reason(k, docked, { here: undefined })).toBeUndefined();
    }
  });
});
