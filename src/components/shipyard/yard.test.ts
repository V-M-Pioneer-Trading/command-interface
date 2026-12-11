import { describe, expect, it } from "vitest";
import type { Shipyard, Waypoint } from "../../api/navigationService";
import { shipSpriteId } from "../../map/sprites/ships";
import { readYard, shipyardsIn } from "./yard";

const yardOf = (y: unknown): Shipyard => y as Shipyard;
const waypoint = (symbol: string, traits: string[]): Waypoint =>
  ({ symbol, type: "PLANET", x: 0, y: 0, traits: traits.map((t) => ({ symbol: t })) });

const FULL_HAULER = {
  type: "SHIP_LIGHT_HAULER",
  name: "Light Hauler",
  description: "Cargo first.",
  supply: "MODERATE",
  purchasePrice: 172_000,
  frame: { symbol: "FRAME_LIGHT_FREIGHTER", name: "Light Freighter", moduleSlots: 3, mountingPoints: 1, fuelCapacity: 80 },
  reactor: { symbol: "REACTOR_FUSION_I", name: "Fusion Reactor I" },
  engine: { symbol: "ENGINE_ION_DRIVE_I", name: "Ion Drive I", speed: 30 },
  modules: [
    { symbol: "MODULE_CARGO_HOLD_I", name: "Cargo Hold", capacity: 15 },
    { symbol: "MODULE_CARGO_HOLD_II", name: "Expanded Cargo Hold", capacity: 40 },
    { symbol: "MODULE_CREW_QUARTERS_I", name: "Crew Quarters" },
  ],
  mounts: [{ symbol: "MOUNT_SENSOR_ARRAY_I", name: "Sensor Array I" }],
  crew: { required: 2, capacity: 8 },
};

describe("readYard", () => {
  it("a yard that lists only types: every type in order, no price, unpriced, the type in words", () => {
    const read = readYard(yardOf({ symbol: "X1-A-H1", shipTypes: [{ type: "SHIP_PROBE" }, { type: "SHIP_LIGHT_HAULER" }] }));
    expect(read.unpriced).toBe(true);
    expect(read.ships.map((s) => [s.type, s.name, s.price, s.supply, s.description])).toEqual([
      ["SHIP_PROBE", "Probe", undefined, "—", ""],
      ["SHIP_LIGHT_HAULER", "Light hauler", undefined, "—", ""],
    ]);
    for (const s of read.ships) {
      expect([s.frame, s.reactor, s.engine, s.modules, s.mounts, s.capacity]).toEqual(["—", "—", "—", "—", "—", "— · — · —"]);
    }
  });

  it("a fully priced yard is not unpriced; a type with a price takes name, description, supply and the fit from its entry", () => {
    const read = readYard(yardOf({ shipTypes: [{ type: "SHIP_LIGHT_HAULER" }], ships: [FULL_HAULER] }));
    expect(read.unpriced).toBe(false);
    const [hauler] = read.ships;
    expect(hauler).toEqual({
      type: "SHIP_LIGHT_HAULER",
      name: "Light Hauler",
      description: "Cargo first.",
      spriteId: shipSpriteId("FRAME_LIGHT_FREIGHTER"),
      supply: "MODERATE",
      price: 172_000,
      frame: "Light Freighter · 3 module slots · 1 mounts",
      reactor: "Fusion Reactor I",
      engine: "Ion Drive I · speed 30",
      modules: "Cargo Hold, Expanded Cargo Hold, Crew Quarters",
      mounts: "Sensor Array I",
      capacity: "55 · 80 · 8",
    });
  });

  it("a partly priced yard is unpriced, and each type has its own price or none", () => {
    const read = readYard(
      yardOf({
        shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }],
        ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }],
      }),
    );
    expect(read.unpriced).toBe(true);
    expect(read.ships.map((s) => s.price)).toEqual([3000, undefined]);
  });

  it("shows — for every absent field of a priced entry, and the type in words for an absent name", () => {
    const [ship] = readYard(yardOf({ shipTypes: [{ type: "SHIP_MINING_DRONE" }], ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }] })).ships;
    expect(ship).toMatchObject({
      name: "Mining drone",
      description: "",
      supply: "—",
      price: 3000,
      frame: "—",
      reactor: "—",
      engine: "—",
      modules: "—",
      mounts: "—",
      capacity: "— · — · —",
    });
  });

  it("shows None for a modules or mounts list that is there and empty, and 0 for a ship with no cargo hold", () => {
    const [ship] = readYard(
      yardOf({
        shipTypes: [{ type: "SHIP_PROBE" }],
        ships: [{ type: "SHIP_PROBE", purchasePrice: 1, modules: [{ symbol: "MODULE_CREW_QUARTERS_I", name: "Crew Quarters" }], mounts: [] }],
      }),
    ).ships;
    expect(ship?.mounts).toBe("None");
    expect(ship?.capacity).toBe("0 · — · —");
  });

  it("does not throw on odd field types, and shows — for each", () => {
    const odd = {
      type: "SHIP_PROBE",
      name: 7,
      description: null,
      supply: ["HIGH"],
      purchasePrice: "3000",
      frame: "FRAME_PROBE",
      reactor: { name: 5 },
      engine: { name: "Ion", speed: "fast" },
      modules: "none",
      mounts: [null, 3, { name: 4 }, { name: "Sensor" }],
      crew: { capacity: "many" },
    };
    const read = readYard(yardOf({ shipTypes: [{ type: "SHIP_PROBE" }], ships: [odd] }));
    const [ship] = read.ships;
    expect(ship).toMatchObject({
      name: "Probe",
      description: "",
      supply: "—",
      price: undefined,
      frame: "—",
      reactor: "—",
      engine: "Ion",
      modules: "—",
      mounts: "Sensor",
      capacity: "— · — · —",
    });
    expect(read.unpriced).toBe(true);
    expect(() => readYard(yardOf({ shipTypes: "nope", ships: 4 }))).not.toThrow();
    expect(() => readYard(yardOf({}))).not.toThrow();
  });

  it("an empty or absent type list has no ships and is not unpriced", () => {
    expect(readYard(yardOf({ shipTypes: [] }))).toEqual({ ships: [], unpriced: false });
    expect(readYard(yardOf({ symbol: "X1-A-H1" }))).toEqual({ ships: [], unpriced: false });
  });

  it("a type of no known frame draws the utility family's sprite", () => {
    const [ship] = readYard(yardOf({ shipTypes: [{ type: "SHIP_FROM_THE_FUTURE" }] })).ships;
    expect(ship?.spriteId).toBe(shipSpriteId(undefined));
  });
});

describe("shipyardsIn", () => {
  it("is the waypoints with the SHIPYARD trait, in symbol order with numbers read as numbers", () => {
    const list = [
      waypoint("X1-A-H10", ["SHIPYARD"]),
      waypoint("X1-A-B2", ["MARKETPLACE"]),
      waypoint("X1-A-H2", ["MARKETPLACE", "SHIPYARD"]),
      waypoint("X1-A-A1", ["SHIPYARD"]),
    ];
    expect(shipyardsIn(list).map((w) => w.symbol)).toEqual(["X1-A-A1", "X1-A-H2", "X1-A-H10"]);
    expect(shipyardsIn([waypoint("X1-A-B2", [])])).toEqual([]);
  });
});

describe("readYard sprites at X1-PZ26-A2", () => {
  // The yard lists its types to anyone; none of our ships has been there, so no entry carries a frame to draw by.
  const read = readYard(
    yardOf({
      symbol: "X1-PZ26-A2",
      shipTypes: [{ type: "SHIP_LIGHT_SHUTTLE" }, { type: "SHIP_LIGHT_HAULER" }, { type: "SHIP_PROBE" }],
    }),
  );
  const spriteOf = (type: string) => read.ships.find((s) => s.type === type)?.spriteId;

  it("draws the three unpriced types with at least two different sprites", () => {
    expect(new Set(read.ships.map((s) => s.spriteId)).size).toBeGreaterThanOrEqual(2);
  });

  it("draws a probe unlike a light hauler", () => {
    expect(spriteOf("SHIP_PROBE")).toBeDefined();
    expect(spriteOf("SHIP_PROBE")).not.toBe(spriteOf("SHIP_LIGHT_HAULER"));
  });

  it("draws a type through the frame table of ships.ts: a light hauler like the light freighter frame", () => {
    expect(spriteOf("SHIP_LIGHT_HAULER")).toBe(shipSpriteId("FRAME_LIGHT_FREIGHTER"));
    expect(spriteOf("SHIP_PROBE")).toBe(shipSpriteId("FRAME_PROBE"));
  });

  it("keeps the entry's own frame symbol over the type's, and the fallback for a type it does not know", () => {
    const priced = readYard(yardOf({ shipTypes: [{ type: "SHIP_PROBE" }], ships: [{ type: "SHIP_PROBE", frame: { symbol: "FRAME_CARRIER" } }] }));
    expect(priced.ships[0]?.spriteId).toBe(shipSpriteId("FRAME_CARRIER"));
    expect(readYard(yardOf({ shipTypes: [{ type: "SHIP_FROM_THE_FUTURE" }] })).ships[0]?.spriteId).toBe(shipSpriteId(undefined));
  });
});
