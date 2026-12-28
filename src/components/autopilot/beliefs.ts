import type { UseQueryResult } from "@tanstack/react-query";
import type { CalibratedModel, Knob } from "../../api/automationService";
import { formatNumber } from "../../utils/formatNumber";
import { nonEmpty } from "../../utils/nonEmpty";
import { beliefOfKnob, modelBeliefs, type Belief } from "./knobCatalogue";

/**
 * The model read as the Knobs tab may state it: only a `success` with data is an answer. A pending or failed read (a
 * failed refetch after an answer too) and `null` say so, and nothing of the model is shown as fact.
 */
export type ModelRead =
  | { state: "answered"; model: CalibratedModel }
  | { state: "pending" | "unavailable" }
  | { state: "failed"; message: string };

export function modelRead(query: Pick<UseQueryResult<CalibratedModel>, "status" | "data" | "error">): ModelRead {
  if (query.status === "pending") return { state: "pending" };
  if (query.status === "error") return { state: "failed", message: nonEmpty(query.error?.message) ?? "Request failed" };
  return query.data ? { state: "answered", model: query.data } : { state: "unavailable" };
}

/**
 * The belief a knob holds the assumption of, as the planner has it now; `undefined` without an answer. While it is still
 * an assumption, its value is the knob's own (the server builds it from the knob), so a save shows at once even while the
 * model read lags.
 */
export function beliefNow(read: ModelRead, knob: Knob): Belief | undefined {
  const spec = beliefOfKnob(knob.name);
  if (!spec || read.state !== "answered") return undefined;
  const belief = modelBeliefs(read.model, [knob]).beliefs.find((b) => b.key === spec.key);
  if (!belief) return undefined;
  return belief.provenance === "prior" ? { ...belief, value: knob.value } : belief;
}

/** A value of a belief with its unit, as the reader's locale writes it. */
export const withUnit = (value: number, unit: string) => `${formatNumber(value)} ${unit}`;
