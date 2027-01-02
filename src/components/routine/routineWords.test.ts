import { describe, expect, it } from "vitest";

import { LIVE_SITE_ROUTINES, ROUTINES } from "../../testing/routines";
import { workKindLabel } from "../fleet/fleetView";
import { readRoutine, stepsOf } from "./readRoutine";
import { byItselfWords, placeWords, routineSentence, routineStepWords, shortWords } from "./routineWords";

const ALL_ROUTINES = [...ROUTINES, ...LIVE_SITE_ROUTINES];
const steps = (kind: string) => stepsOf(ALL_ROUTINES.flatMap((r) => (r.kind === kind ? (readRoutine(r) ?? []) : [])));

describe("routine words", () => {
  it.each(ALL_ROUTINES.map((r) => r.kind))("%s: the kind, every action and every place of the live read are in words", (kind) => {
    expect(workKindLabel(kind)).not.toBe(kind);
    expect(routineSentence(kind)).toBeDefined();
    for (const step of steps(kind)) {
      expect(byItselfWords(step.action), step.action).toBeDefined();
      expect(shortWords(step)).not.toBe(step.action);
      expect(routineStepWords(step)).not.toContain(step.action);
      if (step.place !== null) expect(placeWords(step.place), step.place).not.toBe(step.place);
    }
  });

  it("words siphoning and construction", () => {
    expect(workKindLabel("siphon")).toBe("Siphoning");
    expect(steps("siphon").map(routineStepWords)).toEqual(["Fly to the assigned field", "Siphon", "Fly to the best market", "Sell the hold"]);
    expect(steps("construction").map(routineStepWords)).toEqual([
      "Fly to the material's seller",
      "Buy the material",
      "Fly to the construction site",
      "Supply the site",
    ]);
  });
});
