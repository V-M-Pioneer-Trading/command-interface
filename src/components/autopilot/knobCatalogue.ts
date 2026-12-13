import type { CalibratedModel, Knob, KnobClass } from "../../api/automationService";

/**
 * What the Knobs and Model tabs know about knob names, in one place. The API carries no groups yet (meta#194), so the
 * frontend maps names to groups here; when the API does, only the policy branch of `catalogueKnobs` changes.
 */

export interface KnobGroup {
  key: string;
  /** `null` for a class that is a flat list (Alerts, Model priors). */
  title: string | null;
  blurb: string | null;
  /** The group's knobs are drawn next to each other (Balance of work: the task weights). */
  sideBySide: boolean;
  knobs: Knob[];
}

export interface KnobSection {
  key: KnobClass;
  title: string;
  /** The one-line text of the class, from the redesign spec. */
  text: string;
  /** Every knob of the class: the count next to its name. */
  count: number;
  /** Each knob of the class in exactly one group; an empty group is not here. */
  groups: KnobGroup[];
}

export interface KnobCatalogue {
  /** Always policy, alert, model, in that order. */
  sections: KnobSection[];
  /** Every knob of every class whose value is not its default, in section order. */
  changed: { knob: Knob; classTitle: string }[];
}

const CLASSES: readonly { key: KnobClass; title: string; text: string }[] = [
  { key: "policy", title: "Policy", text: "Fleet preferences. You and the supervisor may change them." },
  { key: "alert", title: "Alerts", text: "What counts as something being wrong. Only you may change them." },
  {
    key: "model",
    title: "Model priors",
    text: "Assumptions used until the fleet has measured the real value. Only you may change them.",
  },
];

/** The Policy groups, in the order they are drawn, with the knobs that belong to each in the order they are drawn. */
const POLICY_GROUPS: readonly { key: string; title: string; blurb: string; sideBySide: boolean; names: readonly string[] }[] = [
  {
    key: "balance",
    title: "Balance of work",
    blurb: "How strongly the planner favours each kind of work, side by side",
    sideBySide: true,
    names: ["mine.taskWeight", "contract.taskWeight"],
  },
  {
    key: "thresholds",
    title: "Thresholds",
    blurb: "When something is worth doing",
    sideBySide: false,
    names: ["contract.minProfitThreshold", "scout.stalenessThresholdHours", "scout.creditsPerRefresh"],
  },
  {
    key: "safety",
    title: "Safety",
    blurb: "Limits the planner never crosses",
    sideBySide: false,
    names: ["credit.reserveFloor", "mine.failureRetryLimit"],
  },
  {
    key: "timing",
    title: "Timing",
    blurb: "How often it reconsiders",
    sideBySide: false,
    names: ["replan.debounceSeconds"],
  },
];

/** The one Alerts knob that is not a threshold: how often the stored copy is checked against the game (meta#297). */
const ALERT_TIMING = { key: "alert-timing", title: "Timing", blurb: "How often the stored copy is checked against the game", names: ["reconcile.intervalMinutes"] } as const;

/** Where a policy knob the map does not know is drawn: last, and only when there is one. */
const OTHER_GROUP = { key: "other", title: "Other", blurb: null, sideBySide: false } as const;

function policyGroups(policy: readonly Knob[]): KnobGroup[] {
  const known = new Set(POLICY_GROUPS.flatMap((g) => g.names));
  const groups: KnobGroup[] = POLICY_GROUPS.map(({ names, ...group }) => ({
    ...group,
    knobs: names.flatMap((name) => policy.filter((k) => k.name === name)),
  }));
  groups.push({ ...OTHER_GROUP, knobs: policy.filter((k) => !known.has(k.name)) });
  return groups.filter((g) => g.knobs.length > 0);
}

/** Alerts: the thresholds as one untitled flat group, then Timing; an empty group is not here. */
function alertGroups(alerts: readonly Knob[]): KnobGroup[] {
  const timing = alerts.filter((k) => (ALERT_TIMING.names as readonly string[]).includes(k.name));
  const flat: KnobGroup = { key: "alert", title: null, blurb: null, sideBySide: false, knobs: alerts.filter((k) => !timing.includes(k)) };
  const timed: KnobGroup = { key: ALERT_TIMING.key, title: ALERT_TIMING.title, blurb: ALERT_TIMING.blurb, sideBySide: false, knobs: timing };
  return [flat, timed].filter((g) => g.knobs.length > 0);
}

/** The three classes with their groups and the changed knobs, from one read of the knobs. */
export function catalogueKnobs(knobs: readonly Knob[]): KnobCatalogue {
  const sections = CLASSES.map(({ key, title, text }): KnobSection => {
    const inClass = knobs.filter((k) => k.class === key);
    const groups: KnobGroup[] =
      key === "policy"
        ? policyGroups(inClass)
        : key === "alert"
          ? alertGroups(inClass)
          : inClass.length > 0
            ? [{ key, title: null, blurb: null, sideBySide: false, knobs: inClass }]
            : [];
    return { key, title, text, count: inClass.length, groups };
  });
  const changed = sections.flatMap((section) =>
    section.groups.flatMap((g) => g.knobs).filter((k) => k.value !== k.default).map((knob) => ({ knob, classTitle: section.title })),
  );
  return { sections, changed };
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

/** The four beliefs in the order the Model tab lists them; each names the knob it falls back to. */
const BELIEFS: readonly { key: BeliefKey; label: string; unit: string; sampleUnit: string; priorKnob: string }[] = [
  { key: "creditsPerCycle", label: "Credits one mining cycle earns", unit: "cr", sampleUnit: "cycles", priorKnob: "mine.creditsPerCyclePrior" },
  { key: "speed", label: "Ship speed", unit: "units/h", sampleUnit: "flights", priorKnob: "travel.speedUnitsPerHourPrior" },
  { key: "overhead", label: "Fixed time per cycle besides travel", unit: "h", sampleUnit: "cycles", priorKnob: "cycle.overheadHoursPrior" },
  { key: "fuel", label: "Fuel cost per unit of distance", unit: "cr", sampleUnit: "refuels", priorKnob: "fuel.creditsPerUnitDistancePrior" },
];

/** The knob the Shipyard section's cash-floor rule and the arm dialog's warning read: credits the autopilot keeps in hand. */
export const RESERVE_FLOOR_KNOB = "credit.reserveFloor";

/** The knob that holds the half-life of an observation; the Model tab quotes its value, never a number of its own. */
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
