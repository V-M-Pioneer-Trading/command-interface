import type { CalibratedModel, Knob, KnobClass } from "../../api/automationService";
import { SHIP_CONDITION_KNOB } from "../ship/shipCondition";

/**
 * What the Knobs tab knows about knob names, in one place. The API carries no groups yet (meta#194), so the
 * frontend maps names to groups here; when the API does, only the policy branch of `catalogueKnobs` changes.
 */

export interface KnobGroup {
  key: string;
  /** `null` for a class that is a flat list (Alerts, Model). */
  title: string | null;
  knobs: Knob[];
}

export interface KnobSection {
  key: KnobClass;
  title: string;
  /** Every knob of the class: the count next to its name. */
  count: number;
  /** Each knob of the class in exactly one group; an empty group is not here. */
  groups: KnobGroup[];
}

export interface KnobCatalogue {
  /** Always policy, alert, model, in that order. */
  sections: KnobSection[];
  /**
   * The groups of every class cut down to the knobs whose value is not their default, empty ones dropped. A group of
   * Alerts or Model carries its class in the title, so there are never two "Timing".
   */
  changed: KnobGroup[];
}

const CLASSES: readonly { key: KnobClass; title: string }[] = [
  { key: "policy", title: "Policy" },
  { key: "alert", title: "Alerts" },
  { key: "model", title: "Model" },
];

/** The Policy groups, in the order they are drawn, with the knobs that belong to each in the order they are drawn. */
const POLICY_GROUPS: readonly { key: string; title: string; names: readonly string[] }[] = [
  { key: "balance", title: "Balance of work", names: ["mine.taskWeight", "contract.taskWeight"] },
  {
    key: "thresholds",
    title: "Thresholds",
    names: ["contract.minProfitThreshold", "scout.stalenessThresholdHours", "scout.creditsPerRefresh"],
  },
  { key: "safety", title: "Safety", names: ["credit.reserveFloor", "mine.failureRetryLimit"] },
  { key: "timing", title: "Timing", names: ["replan.debounceSeconds"] },
];

/** The one Alerts knob that is not a threshold: how often the stored copy is checked against the game (meta#297). */
const ALERT_TIMING = { key: "alert-timing", title: "Timing", names: ["reconcile.intervalMinutes"] } as const;

/** The Alerts knob about the ships themselves (meta#527): the condition under which a ship is a problem. */
const ALERT_SAFETY = { key: "alert-safety", title: "Safety", names: [SHIP_CONDITION_KNOB] } as const;

/** Where a policy knob the map does not know is drawn: last, and only when there is one. */
const OTHER_GROUP = { key: "other", title: "Other" } as const;

function policyGroups(policy: readonly Knob[]): KnobGroup[] {
  const known = new Set(POLICY_GROUPS.flatMap((g) => g.names));
  const groups: KnobGroup[] = POLICY_GROUPS.map(({ names, ...group }) => ({
    ...group,
    knobs: names.flatMap((name) => policy.filter((k) => k.name === name)),
  }));
  groups.push({ ...OTHER_GROUP, knobs: policy.filter((k) => !known.has(k.name)) });
  return groups.filter((g) => g.knobs.length > 0);
}

/** Alerts: the thresholds as one untitled flat group, then Safety, then Timing; an empty group is not here. */
function alertGroups(alerts: readonly Knob[]): KnobGroup[] {
  const named = [ALERT_SAFETY, ALERT_TIMING].map(({ key, title, names }) => ({
    key,
    title,
    knobs: alerts.filter((k) => (names as readonly string[]).includes(k.name)),
  }));
  const flat: KnobGroup = { key: "alert", title: null, knobs: alerts.filter((k) => !named.some((g) => g.knobs.includes(k))) };
  return [flat, ...named].filter((g) => g.knobs.length > 0);
}

/** The one definition of "changed": the value is not the default. */
export function isChanged(knob: Knob): boolean {
  return knob.value !== knob.default;
}

function changedGroups(section: KnobSection): KnobGroup[] {
  const heading = (title: string | null) => {
    if (section.key === "policy") return title;
    return title === null ? section.title : `${section.title} · ${title}`;
  };
  return section.groups
    .map((g) => ({ key: g.key, title: heading(g.title), knobs: g.knobs.filter(isChanged) }))
    .filter((g) => g.knobs.length > 0);
}

/** The three classes with their groups and the changed knobs, from one read of the knobs. */
export function catalogueKnobs(knobs: readonly Knob[]): KnobCatalogue {
  const sections = CLASSES.map(({ key, title }): KnobSection => {
    const inClass = knobs.filter((k) => k.class === key);
    const groups: KnobGroup[] =
      key === "policy"
        ? policyGroups(inClass)
        : key === "alert"
          ? alertGroups(inClass)
          : inClass.length > 0
            ? [{ key, title: null, knobs: inClass }]
            : [];
    return { key, title, count: inClass.length, groups };
  });
  return { sections, changed: sections.flatMap(changedGroups) };
}

export type BeliefKey = "creditsPerCycle" | "speed" | "overhead" | "fuel";

export interface Belief {
  key: BeliefKey;
  label: string;
  value: number;
  unit: string;
  /** `prior` = still the assumption; `measured` = the fleet's own history has replaced it. */
  provenance: "measured" | "prior";
  samples: number;
  sampleUnit: string;
  /** The knob this belief falls back to, or `null` when the knob read does not have it (not answered, or renamed). */
  priorKnob: Knob | null;
}

export interface ModelBeliefs {
  beliefs: Belief[];
  /** How many of the four are measured. */
  measured: number;
}

/** The four beliefs; each names the knob that holds its assumption. */
const BELIEFS: readonly { key: BeliefKey; label: string; unit: string; sampleUnit: string; priorKnob: string }[] = [
  { key: "creditsPerCycle", label: "Credits one mining cycle earns", unit: "cr", sampleUnit: "cycles", priorKnob: "mine.creditsPerCyclePrior" },
  { key: "speed", label: "Ship speed", unit: "units/h", sampleUnit: "flights", priorKnob: "travel.speedUnitsPerHourPrior" },
  { key: "overhead", label: "Fixed time per cycle besides travel", unit: "h", sampleUnit: "cycles", priorKnob: "cycle.overheadHoursPrior" },
  { key: "fuel", label: "Fuel cost per unit of distance", unit: "cr", sampleUnit: "refuels", priorKnob: "fuel.creditsPerUnitDistancePrior" },
];

/** The belief that falls back to this knob, known without a model read; `undefined` for every other knob. */
export function beliefOfKnob(name: string): { key: BeliefKey; label: string; unit: string } | undefined {
  return BELIEFS.find((b) => b.priorKnob === name);
}

/** The knob the Shipyard tab's cash-floor rule and the arm dialog's warning read: credits the autopilot keeps in hand. */
export const RESERVE_FLOOR_KNOB = "credit.reserveFloor";

/** The knob that holds the half-life of an observation; a belief's card quotes its value, never a number of its own. */
export const HALF_LIFE_KNOB = "observation.halfLifeHours";

/** The planner's four beliefs with their provenance, evidence and prior knob. Always four entries. */
export function modelBeliefs(model: CalibratedModel, knobs: readonly Knob[] | undefined): ModelBeliefs {
  const { provenance } = model;
  const value: Record<BeliefKey, number> = {
    creditsPerCycle: model.fleetCreditsPerCycle,
    speed: model.speedUnitsPerHour,
    overhead: model.overheadHours,
    fuel: model.fuelCreditsPerUnitDistance,
  };
  const samples: Record<BeliefKey, number> = {
    creditsPerCycle: provenance.miningSampleCount,
    speed: provenance.flightSampleCount,
    overhead: provenance.miningSampleCount,
    fuel: provenance.refuelSampleCount,
  };
  const beliefs = BELIEFS.map(({ key, label, unit, sampleUnit, priorKnob }): Belief => ({
    key,
    label,
    value: value[key],
    unit,
    provenance: provenance[key],
    samples: samples[key],
    sampleUnit,
    priorKnob: knobs?.find((k) => k.name === priorKnob) ?? null,
  }));
  return { beliefs, measured: beliefs.filter((b) => b.provenance === "measured").length };
}
