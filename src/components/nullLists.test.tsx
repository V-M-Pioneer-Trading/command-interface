import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../context/AlertProvider";
import { OperatorContext, type Operator } from "../context/OperatorContext";
import { shipEarnings } from "../testing/earnings";
import { agentService } from "../api/agentService";
import { FleetSection } from "./fleet/FleetSection";

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: () => false,
};

const renderPanel = (panel: React.ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={operator}>
          {panel}
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
};

// The stored copy answers `[]` for an empty fleet, never a JSON `null` (agent-service, `/copy/ships`).
describe("empty list answers from agent-service", () => {
  afterEach(cleanup);

  it("renders the empty fleet state for an empty /ships", async () => {
    vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
    vi.spyOn(agentService, "getShips").mockResolvedValue([]);
    renderPanel(<FleetSection />);
    expect(await screen.findByText("No ships")).toBeTruthy();
  });
});
