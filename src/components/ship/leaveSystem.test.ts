import { describe, expect, it } from "vitest";
import type { Ship } from "../../api/agentService";
import type { GateRefreshResponse } from "../../api/navigationService";
import { jumpDrawn, jumpTargets, leaveReason, rereadShown, rereadWords, warpDrawn, warpRange, warpTargets } from "./leaveSystem";

const ship = (over: { type?: string; status?: string; system?: string; modules?: { symbol: string; range?: number }[] | null } = {}) =>
  ({
    symbol: "S-1",
    nav: {
      systemSymbol: over.system ?? "X1-A",
      status: over.status ?? "IN_ORBIT",
      route: { destination: { type: over.type ?? "JUMP_GATE" } },
    },
    modules: over.modules === undefined ? [] : over.modules,
  }) as unknown as Ship;

const sys = (symbol: string, over: Partial<{ charted: boolean; connections: string[]; gate: string | null; x: number | null; y: number | null }> = {}) => ({
  symbol,
  charted: true,
  connections: [],
  gate: null,
  x: 0,
  y: 0,
  ...over,
});

describe("drawn", () => {
  it("Jump only at a jump gate, Warp only with a warp drive module", () => {
    expect(jumpDrawn(ship())).toBe(true);
    expect(jumpDrawn(ship({ type: "PLANET" }))).toBe(false);
    expect(warpDrawn(ship({ modules: [{ symbol: "MODULE_WARP_DRIVE_I", range: 800 }] }))).toBe(true);
    expect(warpDrawn(ship({ modules: [{ symbol: "MODULE_CARGO_HOLD_I" }] }))).toBe(false);
    expect(warpDrawn(ship({ modules: null }))).toBe(false);
    expect(warpRange(ship({ modules: [{ symbol: "MODULE_WARP_DRIVE_II", range: 800 }] }))).toBe(800);
  });
});

describe("targets", () => {
  it("jump: the connections of the ship's system, each with its gate or null", () => {
    const systems = [sys("X1-A", { connections: ["X1-B", "X1-C", "X1-D"] }), sys("X1-B", { gate: "X1-B-I1" }), sys("X1-C", { gate: null })];
    expect(jumpTargets(ship(), systems)).toEqual([
      { system: "X1-B", gate: "X1-B-I1" },
      { system: "X1-C", gate: null },
      { system: "X1-D", gate: null },
    ]);
    expect(jumpTargets(ship(), undefined)).toEqual([]);
  });

  it("warp: charted systems, not the own, nearest first; one with no coordinates yet comes last without a distance", () => {
    const systems = [
      sys("X1-A", { x: 0, y: 0 }),
      sys("X1-B", { x: 30, y: 40 }),
      sys("X1-C", { x: 3, y: 4 }),
      sys("X1-D", { charted: false, x: 1, y: 1 }),
      sys("X1-E", { x: null, y: null }),
      sys("X1-A0", { x: null, y: null }),
    ];
    expect(warpTargets(ship(), systems)).toEqual([
      { system: "X1-C", distance: 5 },
      { system: "X1-B", distance: 50 },
      { system: "X1-A0", distance: null },
      { system: "X1-E", distance: null },
    ]);
  });

  it("warp: a charted system with no coordinates is the one target, so Warp is not disabled by an empty list", () => {
    const systems = [sys("X1-A"), sys("X1-H", { x: null, y: null })];
    expect(warpTargets(ship(), systems)).toEqual([{ system: "X1-H", distance: null }]);
    expect(leaveReason("warp", { ship: ship(), blocked: null, cooling: false, systems })).toBeNull();
  });

  it("warp: own coordinates unknown gives symbol order and no distance", () => {
    const systems = [sys("X1-A", { x: null, y: null }), sys("X1-C"), sys("X1-B")];
    expect(warpTargets(ship(), systems)).toEqual([
      { system: "X1-B", distance: null },
      { system: "X1-C", distance: null },
    ]);
  });
});

describe("leaveReason, first match wins", () => {
  const systems = [sys("X1-A", { connections: ["X1-B"] }), sys("X1-B", { gate: "X1-B-I1" })];
  const base = { ship: ship(), blocked: null, cooling: false, systems };

  it("the action gate first", () => {
    expect(leaveReason("jump", { ...base, blocked: "On autopilot", ship: ship({ status: "DOCKED" }) })).toBe("On autopilot");
  });
  it("not in orbit", () => {
    expect(leaveReason("warp", { ...base, ship: ship({ status: "DOCKED" }) })).toBe("Not in orbit");
    expect(leaveReason("jump", { ...base, ship: ship({ status: "IN_TRANSIT" }) })).toBe("Not in orbit");
  });
  it("cooling gates Jump only", () => {
    expect(leaveReason("jump", { ...base, cooling: true })).toBe("Cooling down");
    expect(leaveReason("warp", { ...base, cooling: true })).toBeNull();
  });
  it("an empty connection list no longer blocks Jump (the dialog opens to re-read the gate, meta#351); an empty warp list still does", () => {
    expect(leaveReason("jump", { ...base, systems: [sys("X1-A")] })).toBeNull();
    expect(leaveReason("warp", { ...base, systems: [sys("X1-A")] })).toBe("No charted system to warp to");
  });
  it("applies when nothing stands in the way", () => {
    expect(leaveReason("jump", base)).toBeNull();
    expect(leaveReason("warp", base)).toBeNull();
  });
});

describe("rereadShown (meta#351)", () => {
  it("shown for an empty list or any target without a stored gate, hidden otherwise", () => {
    expect(rereadShown([])).toBe(true);
    expect(rereadShown([{ system: "X1-B", gate: "X1-B-I1" }, { system: "X1-C", gate: null }])).toBe(true);
    expect(rereadShown([{ system: "X1-B", gate: "X1-B-I1" }])).toBe(false);
  });
});

describe("rereadWords (meta#351)", () => {
  it("names each outcome, never a generic error", () => {
    const words = (outcome: GateRefreshResponse["outcome"]) => rereadWords({ outcome, gate: null });
    expect(words("READ")).toMatch(/read/i);
    expect(words("UNCHARTED")).toBe("Gate still uncharted");
    expect(words("UNDER_CONSTRUCTION")).toBe("Gate still under construction");
    expect(words("NO_GATE")).toMatch(/^No known gate for this system/);
    expect(words("NO_GATE")).toMatch(/reload/i);
    expect(words("UNREADABLE")).toMatch(/cannot be read/);
    for (const o of ["READ", "UNCHARTED", "UNDER_CONSTRUCTION", "NO_GATE", "UNREADABLE"] as const) expect(words(o)).not.toMatch(/error|failed/i);
  });
});
