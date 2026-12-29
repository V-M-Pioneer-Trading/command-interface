import type { ContractMoney, ContractsEarnings, FleetEarnings, FleetMoney, ShipsEarnings } from "../api/agentService";

/** Answers of agent-service's earnings reads, for tests. */

export const money = (net: number, rest: Partial<FleetMoney> = {}): FleetMoney =>
  ({ income: Math.max(net, 0), costs: Math.min(net, 0), net, investment: 0, byHandNet: 0, unattributedNet: 0, unexplained: 0, ...rest });

const HOUR_MS = 3_600_000;
const END = Date.UTC(2026, 11, 29, 12);
export const hourEnd = (hoursAgo: number) => new Date(END - hoursAgo * HOUR_MS).toISOString();

/** An hour of the fleet's earnings: `covered`, `net` (`null`: no money at all). */
export type Hour = [covered: boolean, net: number | null];

/** Hours newest first; the total covers the window only when every hour does. */
export function fleetEarnings(hours: Hour[], total: Partial<FleetMoney> = {}, countsSince: string | null = "2026-12-29T09:05:00Z"): FleetEarnings {
  const buckets = hours.map(([covered, net], i) => ({ start: hourEnd(i + 1), end: hourEnd(i), covered, money: net === null ? null : money(net) }));
  const sum = hours.reduce((acc, [, net]) => acc + (net ?? 0), 0);
  const covered = buckets.every((b) => b.covered);
  return {
    countsSince,
    labelledSince: countsSince,
    total: { start: hourEnd(hours.length), end: hourEnd(0), covered, money: countsSince === null ? null : money(sum, total) },
    buckets,
  };
}

export function shipEarnings(covered: boolean, ships: Record<string, number> = {}): ShipsEarnings {
  return {
    countsSince: "2026-12-29T09:05:00Z",
    labelledSince: "2026-12-29T09:05:00Z",
    start: hourEnd(6),
    end: hourEnd(0),
    covered,
    ships: Object.entries(ships).map(([shipSymbol, net]) => ({ shipSymbol, money: money(net) })),
    noShip: null,
  };
}

export const contractMoney = (contractId: string, spent: number | null, net: number | null): ContractMoney =>
  ({ contractId, accepted: null, fulfilled: null, sales: 0, spent, net });

export function contractEarnings(...contracts: ContractMoney[]): ContractsEarnings {
  return { countsSince: "2026-12-29T09:05:00Z", labelledSince: "2026-12-29T09:05:00Z", contracts };
}
