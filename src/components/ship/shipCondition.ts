import type { Ship } from "../../api/agentService";

/** The anomaly of a worn ship (meta#527) and the knob that holds its threshold, in percent; 0 is off. */
export const SHIP_CONDITION_TYPE = "ship_condition_low";
export const SHIP_CONDITION_KNOB = "anomaly.shipConditionPercent";
/** The service's default for the knob, taken when the knobs were not read in this session. */
export const DEFAULT_CONDITION_PERCENT = 50;

const PARTS = ["frame", "reactor", "engine"] as const;
export type ConditionPart = (typeof PARTS)[number];

export const isConditionPart = (value: unknown): value is ConditionPart => (PARTS as readonly unknown[]).includes(value);

export const partTitle = (part: ConditionPart): string => `${part.charAt(0).toUpperCase()}${part.slice(1)}`;

export interface PartCondition {
  part: ConditionPart;
  /** Whole percent, rounded down like the service's anomaly; `null` when the ship copy has no value. */
  percent: number | null;
  low: boolean;
}

/** Frame, reactor and engine of one ship. Low is under the threshold, as the service judges it. */
export function shipCondition(ship: Partial<Pick<Ship, ConditionPart>>, thresholdPercent: number): PartCondition[] {
  return PARTS.map((part) => {
    const condition = ship[part]?.condition;
    if (typeof condition !== "number" || !Number.isFinite(condition)) return { part, percent: null, low: false };
    // toFixed first: 0.29 * 100 is 28.999…
    return { part, percent: Math.floor(Number((condition * 100).toFixed(6))), low: condition < thresholdPercent / 100 };
  });
}
