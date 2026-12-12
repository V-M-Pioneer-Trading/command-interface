import { describe, expect, it } from "vitest";
import type { Ship } from "../../api/agentService";
import type { Shipyard } from "../../api/navigationService";
import { NO_CONTROL_SCOPE_REASON } from "../../context/OperatorContext";
import { ON_AUTOPILOT_REASON } from "../../hooks/handLock";
import {
  HOLD_FULL_REASON,
  IN_TRANSIT_REASON,
  NOT_DOCKED_REASON,
  NO_REQUIREMENTS_NOTE,
  NO_SHIPYARD_REASON,
  holdParts,
  removeControl,
  type OutfitContext,
} from "./outfit";

const WP = "X1-A-C3";
const reqs = (power: number, crew: number, slots: number) => ({ power, crew, slots });
const mod = (symbol: string, r = reqs(1, 0, 1), capacity = 0) => ({ symbol, name: `${symbol} name`, description: "", capacity, range: 0, requirements: r });
const mnt = (symbol: string, r = reqs(1, 0, 0)) => ({ symbol, name: `${symbol} name`, description: "", strength: 1, deposits: null, requirements: r });

const makeShip = (over: Record<string, unknown> = {}) =>
  ({
    symbol: "S-1",
    nav: { systemSymbol: "X1-A", waypointSymbol: WP, status: "DOCKED" },
    crew: { current: 4, required: 2, capacity: 6 },
    frame: { moduleSlots: 4, mountingPoints: 3, requirements: reqs(1, 0, 0) },
    reactor: { powerOutput: 10, requirements: reqs(0, 0, 0) },
    engine: { requirements: reqs(2, 0, 0) },
    modules: [mod("MODULE_A", reqs(1, 0, 2))],
    mounts: [mnt("MOUNT_X")],
    cargo: { units: 5, capacity: 40, inventory: [] },
    ...over,
  }) as unknown as Ship;

const hold = (...items: [string, number?][]) => ({ units: 5, capacity: 40, inventory: items.map(([symbol, units]) => ({ symbol, name: `${symbol} name`, description: "", units: units ?? 1 })) });
const nav = (status: string) => ({ systemSymbol: "X1-A", waypointSymbol: WP, status });

const ctx = (over: Partial<OutfitContext> = {}): OutfitContext => {
  const ship = over.ship ?? makeShip();
  return { ship, fleet: [ship], yard: { symbol: WP, modificationsFee: 100 }, shipyard: "yes", credits: 10_000, blocked: null, ...over };
};
const part = (c: OutfitContext, kind: "module" | "mount", symbol: string) => {
  const p = holdParts(c, kind).find((h) => h.symbol === symbol);
  if (!p) throw new Error(`${symbol} not listed`);
  return p;
};

describe("holdParts: what is listed", () => {
  it("modules and mounts go to their own slot kind; reactors, engines, frames and goods are never listed", () => {
    const ship = makeShip({ cargo: hold(["MODULE_B"], ["MOUNT_Y"], ["REACTOR_Z"], ["ENGINE_Z"], ["FRAME_Z"], ["IRON_ORE", 3]) });
    expect(holdParts(ctx({ ship }), "module").map((p) => p.symbol)).toEqual(["MODULE_B"]);
    expect(holdParts(ctx({ ship }), "mount").map((p) => p.symbol)).toEqual(["MOUNT_Y"]);
  });
  it("a null inventory lists nothing", () => {
    const ship = makeShip({ cargo: { units: 0, capacity: 5, inventory: null } });
    expect(holdParts(ctx({ ship }), "module")).toEqual([]);
  });
});

describe("holdParts: requirements", () => {
  it("come from the same symbol installed on any ship of the fleet", () => {
    const ship = makeShip({ cargo: hold(["MODULE_B"]) });
    const other = makeShip({ symbol: "S-2", modules: [mod("MODULE_B", reqs(3, 0, 1))] });
    const p = part(ctx({ ship, fleet: [ship, other] }), "module", "MODULE_B");
    expect(p.offered).toBe(true);
    expect(p.note).toBeNull();
  });
  it("else from the stored yard read's ships", () => {
    const ship = makeShip({ cargo: hold(["MODULE_B"]) });
    const yard = { symbol: WP, modificationsFee: 100, ships: [{ modules: [{ symbol: "MODULE_B", requirements: reqs(99, 0, 1) }] }] } as unknown as Shipyard;
    const p = part(ctx({ ship, yard }), "module", "MODULE_B");
    expect(p.offered).toBe(false);
    expect(p.reason).toContain("power");
  });
  it("found nowhere: offered with the note", () => {
    const ship = makeShip({ cargo: hold(["MODULE_B"]) });
    const p = part(ctx({ ship }), "module", "MODULE_B");
    expect(p).toMatchObject({ offered: true, enabled: true, note: NO_REQUIREMENTS_NOTE, fee: undefined });
  });
});

describe("holdParts: fit", () => {
  const withPart = (r: ReturnType<typeof reqs>) => {
    const ship = makeShip({ cargo: hold(["MODULE_B"]) });
    const other = makeShip({ symbol: "S-2", modules: [mod("MODULE_B", r)] });
    return part(ctx({ ship, fleet: [ship, other] }), "module", "MODULE_B");
  };
  it("a part that fits is offered", () => {
    expect(withPart(reqs(1, 1, 1))).toMatchObject({ offered: true, enabled: true, reason: null });
  });
  it("too many slots names slots (free = frame slots minus module slots)", () => {
    expect(withPart(reqs(1, 0, 2)).offered).toBe(true);
    const p = withPart(reqs(1, 0, 3));
    expect(p).toMatchObject({ offered: false, enabled: false });
    expect(p.reason).toMatch(/slots/);
  });
  it("too much power names power (reactor minus frame, engine, modules, mounts)", () => {
    // 10 - (1 frame + 2 engine + 1 module + 1 mount) = 5 free
    expect(withPart(reqs(5, 0, 1)).offered).toBe(true);
    const p = withPart(reqs(6, 0, 1));
    expect(p.offered).toBe(false);
    expect(p.reason).toMatch(/power/);
  });
  it("too much crew names crew (capacity minus required)", () => {
    expect(withPart(reqs(1, 4, 1)).offered).toBe(true);
    const p = withPart(reqs(1, 5, 1));
    expect(p.offered).toBe(false);
    expect(p.reason).toMatch(/crew/);
  });
  it("names every short field", () => {
    const p = withPart(reqs(60, 50, 30));
    expect(p.reason).toMatch(/slots/);
    expect(p.reason).toMatch(/power/);
    expect(p.reason).toMatch(/crew/);
  });
  it("absent requirement fields count as 0", () => {
    const ship = makeShip({ cargo: hold(["MOUNT_Y"]), mounts: [{ symbol: "MOUNT_X" }], engine: {}, reactor: { powerOutput: 3 } });
    const other = makeShip({ symbol: "S-2", mounts: [{ symbol: "MOUNT_Y", requirements: {} }] });
    expect(part(ctx({ ship, fleet: [ship, other] }), "mount", "MOUNT_Y").offered).toBe(true);
  });
});

describe("disabled reasons, first wins", () => {
  const ready = () => {
    const ship = makeShip({ cargo: hold(["MOUNT_Y"]) });
    const other = makeShip({ symbol: "S-2", mounts: [mnt("MOUNT_Y")] });
    return { ship, fleet: [ship, other] };
  };
  it("blocked comes first, verbatim", () => {
    for (const reason of [ON_AUTOPILOT_REASON, NO_CONTROL_SCOPE_REASON, "Another action is running"]) {
      const base = ready();
      expect(part(ctx({ ...base, blocked: reason, shipyard: "no" }), "mount", "MOUNT_Y").reason).toBe(reason);
      expect(removeControl(ctx({ ...base, blocked: reason }), "mount", 0).reason).toBe(reason);
    }
  });
  it("in transit disables everything", () => {
    const ship = makeShip({ nav: nav("IN_TRANSIT"), cargo: hold(["MODULE_B"]) });
    expect(removeControl(ctx({ ship }), "module", 0)).toMatchObject({ enabled: false, reason: IN_TRANSIT_REASON });
    expect(removeControl(ctx({ ship }), "mount", 0)).toMatchObject({ enabled: false, reason: IN_TRANSIT_REASON });
    expect(part(ctx({ ship }), "module", "MODULE_B")).toMatchObject({ enabled: false, reason: IN_TRANSIT_REASON });
  });
  it("a mount needs the dock; a module does not", () => {
    const ship = makeShip({ nav: nav("IN_ORBIT"), cargo: hold(["MOUNT_Y"], ["MODULE_B"]) });
    const c = ctx({ ship, fleet: [ship, makeShip({ symbol: "S-2", mounts: [mnt("MOUNT_Y")], modules: [mod("MODULE_B")] })] });
    expect(removeControl(c, "mount", 0)).toMatchObject({ enabled: false, reason: NOT_DOCKED_REASON });
    expect(part(c, "mount", "MOUNT_Y")).toMatchObject({ enabled: false, reason: NOT_DOCKED_REASON });
    expect(removeControl(c, "module", 0).enabled).toBe(true);
    expect(part(c, "module", "MODULE_B").enabled).toBe(true);
  });
  it("a mount needs a shipyard here; unknown traits do not block; a module never needs one", () => {
    const base = ready();
    expect(part(ctx({ ...base, shipyard: "no" }), "mount", "MOUNT_Y")).toMatchObject({ enabled: false, reason: NO_SHIPYARD_REASON });
    expect(removeControl(ctx({ ...base, shipyard: "no" }), "mount", 0)).toMatchObject({ enabled: false, reason: NO_SHIPYARD_REASON });
    expect(part(ctx({ ...base, shipyard: "unknown" }), "mount", "MOUNT_Y").enabled).toBe(true);
    expect(removeControl(ctx({ ...base, shipyard: "no" }), "module", 0).enabled).toBe(true);
  });
  it("remove needs one free unit in the hold", () => {
    const full = makeShip({ cargo: { units: 40, capacity: 40, inventory: [] } });
    expect(removeControl(ctx({ ship: full }), "mount", 0)).toMatchObject({ enabled: false, reason: HOLD_FULL_REASON });
    const almost = makeShip({ cargo: { units: 39, capacity: 40, inventory: [] } });
    expect(removeControl(ctx({ ship: almost }), "mount", 0).enabled).toBe(true);
  });
  it("removing a cargo-hold module is checked against the capacity without it", () => {
    const ship = makeShip({ modules: [mod("MODULE_CARGO_HOLD_I", reqs(0, 0, 1), 30)], cargo: { units: 11, capacity: 40, inventory: [] } });
    expect(removeControl(ctx({ ship }), "module", 0)).toMatchObject({ enabled: false, reason: HOLD_FULL_REASON });
    const ok = makeShip({ modules: [mod("MODULE_CARGO_HOLD_I", reqs(0, 0, 1), 30)], cargo: { units: 9, capacity: 40, inventory: [] } });
    expect(removeControl(ctx({ ship: ok }), "module", 0).enabled).toBe(true);
  });
  it("a known fee above the credits is not affordable", () => {
    const base = ready();
    expect(part(ctx({ ...base, credits: 99 }), "mount", "MOUNT_Y")).toMatchObject({ enabled: false, reason: "Not enough credits (fee 100)" });
    expect(removeControl(ctx({ ...base, credits: 99 }), "mount", 0).reason).toBe("Not enough credits (fee 100)");
    expect(part(ctx({ ...base, credits: 100 }), "mount", "MOUNT_Y").enabled).toBe(true);
    expect(part(ctx({ ...base, credits: undefined }), "mount", "MOUNT_Y").enabled).toBe(true);
  });
  it("a part that does not fit says so before the credits", () => {
    const ship = makeShip({ cargo: hold(["MOUNT_Y"]) });
    const other = makeShip({ symbol: "S-2", mounts: [mnt("MOUNT_Y", reqs(99, 0, 0))] });
    expect(part(ctx({ ship, fleet: [ship, other], credits: 0 }), "mount", "MOUNT_Y").reason).toMatch(/power/);
  });
});

describe("fee", () => {
  it("a mount costs the yard's flat modificationsFee; a module that many times its slots", () => {
    const ship = makeShip({ cargo: hold(["MOUNT_Y"], ["MODULE_B"]) });
    const other = makeShip({ symbol: "S-2", mounts: [mnt("MOUNT_Y")], modules: [mod("MODULE_B", reqs(1, 0, 2))] });
    const c = ctx({ ship, fleet: [ship, other] });
    expect(part(c, "mount", "MOUNT_Y").fee).toBe(100);
    expect(part(c, "module", "MODULE_B").fee).toBe(200);
    expect(removeControl(c, "mount", 0).fee).toBe(100);
    expect(removeControl(c, "module", 0).fee).toBe(200);
  });
  it("is unknown without an answered yard, in transit, for another waypoint, or without a fee field", () => {
    const base = makeShip({ cargo: hold(["MOUNT_Y"]) });
    const at = (over: Partial<OutfitContext>) => removeControl(ctx({ ship: base, ...over }), "mount", 0).fee;
    expect(at({})).toBe(100);
    expect(at({ yard: undefined })).toBeUndefined();
    expect(at({ shipyard: "unknown" })).toBeUndefined();
    expect(at({ yard: { symbol: "X1-A-ZZ", modificationsFee: 100 } })).toBeUndefined();
    expect(at({ yard: { symbol: WP } })).toBeUndefined();
    expect(removeControl(ctx({ ship: makeShip({ nav: nav("IN_TRANSIT") }) }), "mount", 0).fee).toBeUndefined();
  });
  it("a hold module with unknown requirements has no fee (its slots are unknown)", () => {
    const ship = makeShip({ cargo: hold(["MODULE_B"]) });
    expect(part(ctx({ ship }), "module", "MODULE_B").fee).toBeUndefined();
  });
});

describe("fee fails closed (fix 1, finding 3)", () => {
  it("a module whose requirements state no slots has an unknown fee, never a known 0", () => {
    const noSlots = { symbol: "MODULE_NS", name: "NS", description: "", capacity: 0, range: 0, requirements: { power: 1, crew: 0 } };
    const ship = makeShip({ modules: [noSlots], cargo: hold(["MODULE_NS"]) });
    expect(removeControl(ctx({ ship }), "module", 0).fee).toBeUndefined();
    expect(part(ctx({ ship }), "module", "MODULE_NS").fee).toBeUndefined();
  });
  it("a stated 0 slots with a stated fee is a known fee of 0", () => {
    const zero = mod("MODULE_Z", reqs(1, 0, 0));
    const ship = makeShip({ modules: [zero] });
    expect(removeControl(ctx({ ship }), "module", 0).fee).toBe(0);
  });
});

describe("crew-quarters removal is a note, never a disable (fix 2, ruling c)", () => {
  const crewShip = (current: number, over: Record<string, unknown> = {}) =>
    makeShip({ crew: { current, required: 2, capacity: 6 }, modules: [mod("MODULE_CREW_QUARTERS_I", reqs(1, 0, 1), 3)], ...over });
  it("stays enabled, with the note naming the capacity that drops, whether or not the crew would fit", () => {
    for (const current of [1, 3, 4, 9]) {
      const c = removeControl(ctx({ ship: crewShip(current) }), "module", 0);
      expect(c.enabled, String(current)).toBe(true);
      expect(c.reason).toBeNull();
      expect(c.note).toBe("Crew capacity drops by 3; the game checks crew on remove");
    }
  });
  it("a module that states no capacity gets the note without the number", () => {
    const quarters = { ...mod("MODULE_CREW_QUARTERS_I", reqs(1, 0, 1)), capacity: undefined };
    const c = removeControl(ctx({ ship: makeShip({ modules: [quarters] }) }), "module", 0);
    expect(c).toMatchObject({ enabled: true, note: "Crew capacity drops; the game checks crew on remove" });
  });
  it("envoy and passenger modules and ordinary modules have no note", () => {
    for (const symbol of ["MODULE_ENVOY_QUARTERS_I", "MODULE_PASSENGER_CABIN_I", "MODULE_CARGO_X"]) {
      const c = removeControl(ctx({ ship: makeShip({ modules: [mod(symbol, reqs(1, 0, 1), 1)] }) }), "module", 0);
      expect(c, symbol).toMatchObject({ enabled: true, note: null });
    }
  });
});
