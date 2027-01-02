import type { EventLogEntry } from "../../api/automationService";

/**
 * The Log's filter groups: which event type belongs to which group. One explicit map, one type in one group; a type the
 * map does not name (the `ai_*` family, credit snapshots, contract accept/evaluate/reconcile, anything new) is Other,
 * never its own entry.
 */
export type EventGroup = "lifecycle" | "planner" | "ships" | "problems" | "other";

/** The groups in the order the pills show them; Other is last and only drawn with events. */
export const EVENT_GROUPS: readonly EventGroup[] = ["lifecycle", "planner", "ships", "problems", "other"];

export const EVENT_GROUP_LABEL: Record<EventGroup, string> = {
  lifecycle: "Lifecycle",
  planner: "Planner",
  ships: "Ships",
  problems: "Problems",
  other: "Other",
};

const GROUP_TYPES: Record<Exclude<EventGroup, "other">, string[]> = {
  lifecycle: ["armed", "paused", "aborted"],
  planner: [
    "planner_assignment",
    "planner_shadow_assignment",
    "planner_no_viable_target",
    "planner_discarded_after_abort_or_pause",
    "replan_executed",
    "knob_changed",
    "knob_clamped",
  ],
  ships: [
    "mining_survey",
    "mining_survey_ready",
    "mining_survey_expired",
    "mining_extract",
    "mining_cooldown_wait",
    "mining_cargo_full",
    "mining_market_selected",
    "mining_market_reselect",
    "mining_sell",
    "mining_cycle_complete",
    "mining_task_failed",
    "mining_discarded_after_abort",
    "mining_no_market_found",
    "contract_purchase",
    "contract_purchase_skipped",
    "contract_not_flyable",
    "contract_deadline_unreachable",
    "contract_market_changed",
    "contract_put_off",
    "contract_ended_undelivered",
    "contract_deliver",
    "contract_deliver_skipped",
    "scout_market_refresh",
    "contract_fulfilled",
    "dispatch_standby",
    "trade_unclear_settled",
    "refuel_waiting",
    "ship_manual_control_taken",
    "ship_manual_control_returned",
    "manual_task_dropped",
    "construction_ships_changed",
    "construction_assigned",
    "construction_market_refresh",
    "construction_purchase",
    "construction_purchase_skipped",
    "construction_supplied",
    "construction_released",
    "construction_cycle_done",
  ],
  problems: ["mining_tick_error", "contract_discovery_error", "observation_write_error", "repeated_denied_tripped", "trade_unclear_limit", "construction_supply_refused", "construction_leftover", "refuel_refused"],
};

const GROUP_OF = new Map<string, EventGroup>(
  Object.entries(GROUP_TYPES).flatMap(([group, types]) => types.map((t) => [t, group as EventGroup] as const)),
);

/** The group of an event type; Other for a type the map does not name. */
export function eventGroupOf(type: string): EventGroup {
  return GROUP_OF.get(type) ?? "other";
}

/** Each group with its event count: the four fixed groups always (zero kept), then Other only with events. */
export function groupCounts(events: EventLogEntry[]): { group: EventGroup; count: number }[] {
  const counts = new Map<EventGroup, number>();
  for (const e of events) counts.set(eventGroupOf(e.type), (counts.get(eventGroupOf(e.type)) ?? 0) + 1);
  return EVENT_GROUPS.map((group) => ({ group, count: counts.get(group) ?? 0 })).filter(
    (g) => g.group !== "other" || g.count > 0,
  );
}
