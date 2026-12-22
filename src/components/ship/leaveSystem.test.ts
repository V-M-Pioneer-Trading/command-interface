import { describe, expect, it } from "vitest";
import type { Ship } from "../../api/agentService";
import type { GateRefreshResponse } from "../../api/navigationService";
import { NO_CONNECTIONS_KNOWN, jumpDrawn, jumpTargets, leaveOffer, leaveReason, rereadShown, rereadWords, warpDrawn, warpRange, warpTargets } from "./leaveSystem";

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

describe("leaveOffer (meta#399): the bar of a picked system", () => {
  const drive = [{ symbol: "MODULE_WARP_DRIVE_I", range: 800 }];
  const systems = [
    sys("X1-A", { connections: ["X1-B"], x: 0, y: 0 }),
    sys("X1-B", { gate: "X1-B-FAR", x: 3, y: 4 }),
    sys("X1-C", { x: 30, y: 40 }),
    sys("X1-D", { charted: false, x: 1, y: 1 }),
    sys("X1-E", { connections: [], gate: null }),
  ];
  const waypoints = [
    { symbol: "X1-A-P1", type: "PLANET" },
    { symbol: "X1-A-OWN", type: "JUMP_GATE" },
  ];
  const base = { ship: ship(), systems, waypoints, blocked: null, cooling: false, arrive: null, way: null };

  it("a gate-connected system at the gate: Jump is the default and the go button sends the far gate, never the own one", () => {
    const offer = leaveOffer("X1-B", base);
    expect(offer.way).toBe("jump");
    expect(offer.options).toEqual({ jump: null, warp: "No warp drive fitted" });
    expect(offer.go).toEqual({ kind: "jump", gate: "X1-B-FAR", disabled: null });
  });

  it("a ship away from its gate gets Fly to the gate with the OWN system's gate, from the waypoint list, never KnownSystem.gate", () => {
    const away = ship({ type: "PLANET" });
    const offer = leaveOffer("X1-B", { ...base, ship: away, systems: systems.map((s) => (s.symbol === "X1-A" ? { ...s, gate: "X1-A-WRONG" } : s)) });
    expect(offer.go).toEqual({ kind: "gate", gate: "X1-A-OWN", disabled: null });
  });

  it("Fly to the gate is disabled only under way or with no gate in the list; a busy ship may still draw the course", () => {
    const away = { ...base, ship: ship({ type: "PLANET" }) };
    expect(leaveOffer("X1-B", { ...away, blocked: "Busy" }).go).toEqual({ kind: "gate", gate: "X1-A-OWN", disabled: null });
    expect(leaveOffer("X1-B", { ...away, ship: ship({ type: "PLANET", status: "IN_TRANSIT" }) }).go).toEqual({ kind: "gate", gate: "X1-A-OWN", disabled: "Under way" });
    expect(leaveOffer("X1-B", { ...away, waypoints: [{ symbol: "X1-A-P1", type: "PLANET" }] }).go).toEqual({ kind: "gate", gate: null, disabled: "No gate in this system's waypoints" });
    expect(leaveOffer("X1-B", { ...away, waypoints: undefined }).go).toEqual({ kind: "gate", gate: null, disabled: "No gate in this system's waypoints" });
  });

  it("Jump reasons, first match wins: blocked, not in orbit, cooling down, systems not loaded, gate not read yet (systems unread never reaches a bar: nothing can be picked)", () => {
    const go = (over: object) => leaveOffer("X1-B", { ...base, ...over }).go;
    expect(go({ blocked: "Busy", ship: ship({ status: "DOCKED" }), cooling: true })).toMatchObject({ kind: "jump", disabled: "Busy" });
    expect(go({ ship: ship({ status: "DOCKED" }), cooling: true })).toMatchObject({ disabled: "Not in orbit" });
    expect(go({ cooling: true })).toMatchObject({ disabled: "Cooling down" });
        const unread = systems.map((s) => (s.symbol === "X1-B" ? { ...s, gate: null } : s));
    expect(go({ systems: unread })).toEqual({ kind: "jump", gate: null, disabled: "Gate not read yet" });
  });

  it("Warp: reasons (blocked, not in orbit, then Choose a waypoint); the default way is Warp only when Jump cannot reach", () => {
    const warper = { ...base, ship: ship({ modules: drive }) };
    const far = leaveOffer("X1-C", warper);
    expect(far.options).toEqual({ jump: "Not connected to this system by a gate", warp: null });
    expect(far.way).toBe("warp");
    expect(far.go).toEqual({ kind: "warp", disabled: "Choose a waypoint" });
    expect(leaveOffer("X1-C", { ...warper, arrive: "X1-C-1" }).go).toEqual({ kind: "warp", disabled: null });
    expect(leaveOffer("X1-C", { ...warper, arrive: "X1-C-1", blocked: "Busy" }).go).toEqual({ kind: "warp", disabled: "Busy" });
    expect(leaveOffer("X1-C", { ...warper, arrive: "X1-C-1", ship: ship({ modules: drive, status: "DOCKED" }) }).go).toEqual({ kind: "warp", disabled: "Not in orbit" });
    // Both reach: Jump stays the default, and the other way can be chosen.
    const both = { ...warper };
    expect(leaveOffer("X1-B", both).way).toBe("jump");
    expect(leaveOffer("X1-B", { ...both, way: "warp" }).way).toBe("warp");
    // A chosen way that cannot reach falls back to the one that can.
    expect(leaveOffer("X1-C", { ...warper, way: "jump" }).way).toBe("warp");
  });

  it("neither way reaches: both options say why, the go button is disabled with the reason, no way is chosen", () => {
    const offer = leaveOffer("X1-D", base);
    expect(offer.way).toBeNull();
    expect(offer.options).toEqual({ jump: "Not connected to this system by a gate", warp: "No warp drive fitted" });
    expect(offer.go).toEqual({ kind: "none", reason: "Not connected to this system by a gate; no warp drive fitted" });
    expect(leaveOffer("X1-D", { ...base, ship: ship({ modules: drive }) }).options.warp).toBe("Not charted");
  });

  it("the own system has no connections stored (gate unread, meta#351): Jump says so, not 'Not connected', and the offer is none without a drive", () => {
    const unread = [sys("X1-A", { connections: [] }), sys("X1-B", { gate: "X1-B-I1" })];
    const offer = leaveOffer("X1-B", { ...base, systems: unread });
    expect(offer.options.jump).toBe(NO_CONNECTIONS_KNOWN);
    expect(offer.go).toEqual({ kind: "none", reason: `${NO_CONNECTIONS_KNOWN}; no warp drive fitted` });
  });

  it("the ship's own system has nothing to go to", () => {
    expect(leaveOffer("X1-A", base)).toMatchObject({ way: null, go: { kind: "none", reason: "This is the ship's own system" } });
  });

  it("unloaded systems: Jump says so rather than claiming there is no gate", () => {
    expect(leaveOffer("X1-B", { ...base, systems: undefined }).options.jump).toBe("Known systems not loaded yet");
  });
});
