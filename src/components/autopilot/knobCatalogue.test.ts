import { describe, expect, it } from "vitest";
import type { CalibratedModel, Knob, KnobClass } from "../../api/automationService";
import { catalogueKnobs, beliefOfKnob, modelBeliefs } from "./knobCatalogue";

const knob = (name: string, cls: KnobClass = "policy", value = 1, def = 1): Knob =>
  ({ name, class: cls, value, default: def, min: 0, max: 100, description: "" });

describe("catalogueKnobs", () => {
  it("always holds the three classes in order, with a title and a count each", () => {
    const { sections } = catalogueKnobs([knob("a", "alert"), knob("b", "alert"), knob("c", "policy")]);
    expect(sections.map((s) => [s.key, s.count])).toEqual([["policy", 1], ["alert", 2], ["model", 0]]);
    expect(sections.map((s) => s.title)).toEqual(["Policy", "Alerts", "Model"]);
  });

  it("puts each policy knob in its group, groups in map order, an empty group dropped", () => {
    const { sections } = catalogueKnobs([
      knob("replan.debounceSeconds"),
      knob("contract.taskWeight"),
      knob("mine.taskWeight"),
      knob("credit.reserveFloor"),
    ]);
    const groups = sections[0]?.groups.map((g) => [g.title, g.knobs.map((k) => k.name)]);
    expect(groups).toEqual([
      ["Balance of work", ["mine.taskWeight", "contract.taskWeight"]],
      ["Safety", ["credit.reserveFloor"]],
      ["Timing", ["replan.debounceSeconds"]],
    ]);
  });

  it("puts a policy knob the map does not know under Other, last, and nowhere else", () => {
    const { sections } = catalogueKnobs([knob("mystery.knob"), knob("replan.debounceSeconds")]);
    const groups = sections[0]?.groups ?? [];
    expect(groups.at(-1)).toMatchObject({ title: "Other" });
    expect(groups.filter((g) => g.knobs.some((k) => k.name === "mystery.knob"))).toHaveLength(1);
  });

  it("keeps Alerts and Model as one untitled list each, whatever their names", () => {
    const { sections } = catalogueKnobs([knob("replan.debounceSeconds", "alert"), knob("x", "model")]);
    expect(sections[1]?.groups).toHaveLength(1);
    expect(sections[1]?.groups[0]?.title).toBeNull();
    expect(sections[1]?.groups[0]?.knobs.map((k) => k.name)).toEqual(["replan.debounceSeconds"]);
    expect(sections[2]?.groups[0]?.knobs.map((k) => k.name)).toEqual(["x"]);
  });

  it("puts reconcile.intervalMinutes in a Timing group after the flat alert thresholds", () => {
    const { sections } = catalogueKnobs([knob("reconcile.intervalMinutes", "alert", 5, 5), knob("anomaly.shipIdleMinutes", "alert")]);
    expect(sections[1]?.count).toBe(2);
    expect(sections[1]?.groups.map((g) => [g.title, g.knobs.map((k) => k.name)])).toEqual([
      [null, ["anomaly.shipIdleMinutes"]],
      ["Timing", ["reconcile.intervalMinutes"]],
    ]);
  });

  it("puts the ship condition threshold in an Alerts group Safety, between the thresholds and Timing", () => {
    const { sections, changed } = catalogueKnobs([
      knob("reconcile.intervalMinutes", "alert"),
      knob("anomaly.shipConditionPercent", "alert", 40, 50),
      knob("anomaly.shipIdleMinutes", "alert"),
    ]);
    expect(sections[1]?.groups.map((g) => [g.title, g.knobs.map((k) => k.name)])).toEqual([
      [null, ["anomaly.shipIdleMinutes"]],
      ["Safety", ["anomaly.shipConditionPercent"]],
      ["Timing", ["reconcile.intervalMinutes"]],
    ]);
    expect(changed.map((g) => g.title)).toEqual(["Alerts · Safety"]);
  });

  it("draws no empty Timing group, and the knob alone is not an untitled list", () => {
    expect(catalogueKnobs([knob("anomaly.shipIdleMinutes", "alert")]).sections[1]?.groups.map((g) => g.title)).toEqual([null]);
    expect(catalogueKnobs([knob("reconcile.intervalMinutes", "alert")]).sections[1]?.groups.map((g) => g.title)).toEqual(["Timing"]);
  });

  it("lists the knobs off their default from every class, under headings that carry the class", () => {
    const { changed } = catalogueKnobs([
      knob("a", "model", 2, 1),
      knob("b", "policy", 1, 1),
      knob("c", "alert", 5, 3),
      knob("d", "policy", 0, 1),
    ]);
    expect(changed.map((g) => [g.title, g.knobs.map((k) => k.name)])).toEqual([["Other", ["d"]], ["Alerts", ["c"]], ["Model", ["a"]]]);
  });

  it("says which knobs hold an assumption", () => {
    expect(beliefOfKnob("travel.speedUnitsPerHourPrior")).toMatchObject({ key: "speed", label: "Ship speed", unit: "units/h" });
    expect(beliefOfKnob("observation.halfLifeHours")).toBeUndefined();
  });

  it("has no groups and nothing changed for no knobs", () => {
    const { sections, changed } = catalogueKnobs([]);
    expect(sections.every((s) => s.groups.length === 0 && s.count === 0)).toBe(true);
    expect(changed).toEqual([]);
  });
});

type Provenance = CalibratedModel["provenance"];
const model = (over: Partial<Provenance> = {}): CalibratedModel => ({
  creditsPerCycleByWaypoint: {},
  fleetCreditsPerCycle: 5000,
  speedUnitsPerHour: 30,
  overheadHours: 0.3,
  fuelCreditsPerUnitDistance: 5,
  provenance: {
    waypointsWithOwnAverage: [],
    refuelSampleCount: 4,
    flightSampleCount: 3,
    miningSampleCount: 2,
    fuel: "prior",
    overhead: "prior",
    speed: "prior",
    creditsPerCycle: "prior",
    ...over,
  },
});

describe("modelBeliefs", () => {
  it("always returns the four beliefs with value, provenance and the sample count that backs each", () => {
    const { beliefs, measured } = modelBeliefs(model({ speed: "measured" }), []);
    expect(beliefs.map((b) => [b.key, b.value, b.provenance, b.samples, b.sampleUnit])).toEqual([
      ["creditsPerCycle", 5000, "prior", 2, "cycles"],
      ["speed", 30, "measured", 3, "flights"],
      ["overhead", 0.3, "prior", 2, "cycles"],
      ["fuel", 5, "prior", 4, "refuels"],
    ]);
    expect(measured).toBe(1);
  });

  it("names the prior knob object when the knob read has it, null when it does not", () => {
    const speed = knob("travel.speedUnitsPerHourPrior", "model");
    const { beliefs } = modelBeliefs(model(), [speed]);
    expect(beliefs.map((b) => b.priorKnob)).toEqual([null, speed, null, null]);
    expect(modelBeliefs(model(), undefined).beliefs.every((b) => b.priorKnob === null)).toBe(true);
  });
});
