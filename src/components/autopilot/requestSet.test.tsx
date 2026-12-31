import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentService, type Ship } from "../../api/agentService";
import { automationService, type Anomaly } from "../../api/automationService";
import { fleetEarnings } from "../../testing/earnings";
import { fleetService } from "../../api/fleetService";
import { navigationService } from "../../api/navigationService";
import { AlertProvider } from "../../context/AlertProvider";
import { StatusTab } from "./StatusTab";

/**
 * meta#441: opening the Status tab costs no request it does not cost today. The set (service call and arguments, each
 * once) was captured on the code before the redesign. Nothing is sent by an open that is a write.
 */

const ship = (symbol: string) =>
  ({
    symbol,
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-A1", status: "DOCKED", route: { destination: { symbol: "X1-A-Z9" } } },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 10, capacity: 40 },
  }) as Ship;

const problem = { id: "a", type: "ship_idle", dedupeKey: "a", detectedAt: "2026-12-10T10:00:00Z", detail: { shipSymbol: "S-1" }, deliveredAt: null, deliveryAttempts: 0, acknowledgement: null } as unknown as Anomaly;

const SERVICES = { agentService, automationService, fleetService, navigationService };

let calls: string[];
beforeEach(() => {
  calls = [];
  for (const [serviceName, service] of Object.entries(SERVICES)) {
    for (const key of Object.keys(service) as (keyof typeof service)[]) {
      const original = service[key] as unknown;
      if (typeof original !== "function") continue;
      vi.spyOn(service as Record<string, (...a: unknown[]) => unknown>, key).mockImplementation((...args: unknown[]) => {
        calls.push(`${serviceName}.${String(key)}(${JSON.stringify(args)})`);
        return Promise.resolve([]);
      });
    }
  }
  vi.spyOn(agentService, "getShips").mockImplementation(() => { calls.push("agentService.getShips([])"); return Promise.resolve([ship("S-1"), ship("S-2")]); });
  vi.spyOn(agentService, "getFleetEarnings").mockImplementation(() => { calls.push("agentService.getFleetEarnings([])"); return Promise.resolve(fleetEarnings([[true, 1]])); });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openRequests(anomalies: Anomaly[]): Promise<string[]> {
  vi.spyOn(automationService, "getAnomaliesDigest").mockImplementation((...args) => { calls.push(`automationService.getAnomaliesDigest(${JSON.stringify(args)})`); return Promise.resolve({ anomalies, events: [] }); });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <StatusTab />
      </AlertProvider>
    </QueryClientProvider>,
  );
  await screen.findAllByText("S-2");
  // Let every read settle, and a second beat for anything a late answer would start.
  for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 20)));
  return [...new Set(calls)].sort();
}

describe("the Status tab's request set on open (meta#441)", () => {
  it.each([["with a problem", [problem]], ["with no problem", []]])("%s", async (_name, anomalies) => {
    const set = await openRequests(anomalies);
    expect(set.filter((c) => !/\.(?:get|is)\w*\(/.test(c))).toEqual([]);
    expect(set).toMatchSnapshot();
  });
});
