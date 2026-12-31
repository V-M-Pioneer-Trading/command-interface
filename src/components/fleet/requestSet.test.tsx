import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Ship } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { shipEarnings } from "../../testing/earnings";
import { fleetService } from "../../api/fleetService";
import { navigationService } from "../../api/navigationService";
import { FleetSection } from "./FleetSection";

/**
 * meta#405: opening the Fleet section costs no request it does not cost today. The set is written out here (service call
 * and arguments, each once), captured on the code before the redesign. Nothing is sent by an open that is a write.
 */

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
};

const ship = (symbol: string) =>
  ({
    symbol,
    frame: { symbol: "FRAME_PROBE" },
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-A1", status: "DOCKED", route: { destination: { symbol: "X1-A-Z9" } } },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 10, capacity: 40 },
  }) as Ship;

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
  vi.spyOn(agentService, "getShipEarnings").mockImplementation(() => { calls.push("agentService.getShipEarnings([])"); return Promise.resolve(shipEarnings(true)); });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openRequests(waypoint?: string): Promise<string[]> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
          <FleetSection {...(waypoint !== undefined && { waypoint })} />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByRole("table");
  // Let every read settle, and a second beat for anything a late answer would start.
  for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 20)));
  return [...new Set(calls)].sort();
}

describe("the Fleet section's request set on open (meta#405)", () => {
  it.each([["#/fleet", undefined], ["#/fleet/<waypoint>", "X1-A-A1"]])("%s", async (_name, waypoint) => {
    const set = await openRequests(waypoint);
    expect(set.filter((c) => !/\.(?:get|is)\w*\(/.test(c))).toEqual([]);
    expect(set).toMatchSnapshot();
  });
});
