import { describe, expect, it } from "vitest";
import type { EventLogEntry } from "../../api/automationService";
import { eventGroupOf, groupCounts, type EventGroup } from "./eventGroups";

const ev = (type: string): EventLogEntry => ({ id: type, type, occurredAt: "2026-12-10T10:00:00Z", detail: {} });

const MAP: Record<Exclude<EventGroup, "other">, string[]> = {
  lifecycle: ["armed", "paused", "aborted"],
  planner: [
    "planner_assignment", "planner_shadow_assignment", "planner_no_viable_target", "planner_discarded_after_abort_or_pause",
    "replan_executed", "knob_changed", "knob_clamped",
  ],
  ships: [
    "mining_survey", "mining_survey_ready", "mining_survey_expired", "mining_extract", "mining_cooldown_wait",
    "mining_cargo_full", "mining_market_selected", "mining_market_reselect", "mining_sell", "mining_cycle_complete",
    "mining_task_failed", "mining_discarded_after_abort", "mining_no_market_found", "contract_purchase",
    "contract_purchase_skipped", "contract_not_flyable", "contract_deadline_unreachable", "contract_market_changed", "contract_put_off", "contract_ended_undelivered", "contract_deliver", "contract_deliver_skipped", "scout_market_refresh",
    "contract_fulfilled", "dispatch_standby", "trade_unclear_settled",
    "ship_manual_control_taken", "ship_manual_control_returned", "manual_task_dropped",
  ],
  problems: ["mining_tick_error", "contract_discovery_error", "observation_write_error", "repeated_denied_tripped", "trade_unclear_limit"],
};

describe("eventGroupOf", () => {
  it.each(Object.entries(MAP).flatMap(([g, types]) => types.map((t) => [t, g] as const)))("puts %s in %s", (type, group) => {
    expect(eventGroupOf(type)).toBe(group);
  });

  it("puts a type the map does not know, and the types left out on purpose, in other", () => {
    for (const t of ["brand_new_thing", "ai_review", "agent_credits_snapshot", "contract_accepted", "contract_accept_blocked", "contract_accept_attempted", "contract_evaluated", "contract_reconciled"]) {
      expect(eventGroupOf(t)).toBe("other");
    }
  });
});

describe("groupCounts", () => {
  it("lists the four fixed groups in order, zero counts kept, and no Other without events", () => {
    expect(groupCounts([])).toEqual([
      { group: "lifecycle", count: 0 },
      { group: "planner", count: 0 },
      { group: "ships", count: 0 },
      { group: "problems", count: 0 },
    ]);
  });

  it("counts each event in its group and puts Other last when it has events", () => {
    expect(groupCounts([ev("armed"), ev("mining_sell"), ev("mining_extract"), ev("brand_new_thing"), ev("knob_changed")])).toEqual([
      { group: "lifecycle", count: 1 },
      { group: "planner", count: 1 },
      { group: "ships", count: 2 },
      { group: "problems", count: 0 },
      { group: "other", count: 1 },
    ]);
  });
});
