import { describe, expect, it } from "vitest";
import type { EventLogEntry } from "../../api/automationService";
import { knobChanges } from "./knobChanges";

const event = (id: string, type: string, detail: Record<string, unknown>): EventLogEntry => ({
  id,
  type,
  occurredAt: `2026-12-10T10:00:0${id}Z`,
  detail,
});

describe("knobChanges", () => {
  it("lists one knob's changes and clamps in the order sent", () => {
    const events = [
      event("3", "knob_changed", { name: "a", previousValue: 2, newValue: 3, actor: "user_1" }),
      event("2", "knob_clamped", { name: "a", previousValue: 12, newValue: 2 }),
    ];
    expect(knobChanges(events, "a")).toEqual([
      { id: "3", at: "2026-12-10T10:00:03Z", from: 2, to: 3, actor: "user_1", clamped: false },
      { id: "2", at: "2026-12-10T10:00:02Z", from: 12, to: 2, actor: undefined, clamped: true },
    ]);
  });

  it("leaves out other knobs, other event types and an entry without two finite numbers", () => {
    const events = [
      event("1", "knob_changed", { name: "b", previousValue: 2, newValue: 3 }),
      event("2", "planner_assignment", { name: "a", previousValue: 2, newValue: 3 }),
      event("3", "knob_changed", { name: "a", previousValue: "2", newValue: 3 }),
      event("4", "knob_changed", { name: "a", previousValue: 2, newValue: null }),
      event("5", "knob_clamped", { name: "a", newValue: 3 }),
      event("6", "knob_changed", { name: "a", previousValue: 0, newValue: 1 }),
    ];
    expect(knobChanges(events, "a").map((c) => c.id)).toEqual(["6"]);
  });
});
