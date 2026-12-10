import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import type { Ship } from "../../api/agentService";
import { navigationService, type SystemWaypointsResponse } from "../../api/navigationService";
import { X1_PZ26 } from "../../map/x1Pz26.fixture";
import { ShipMiniMap } from "./ShipMiniMap";

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
};

const ship = {
  symbol: "VNM-7",
  registration: { role: "COMMAND" },
  nav: {
    systemSymbol: "X1-PZ26",
    waypointSymbol: "X1-PZ26-A1",
    status: "IN_ORBIT",
    flightMode: "CRUISE",
    route: { origin: { symbol: "X1-PZ26-A1" }, destination: { symbol: "X1-PZ26-A1" } },
  },
  frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
} as unknown as Ship;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ShipMiniMap", () => {
  it("names its one ship in a chip with the full symbol, and no waypoint", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue({ data: X1_PZ26 } as unknown as SystemWaypointsResponse);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <OperatorContext.Provider value={operator}>
          <ShipMiniMap ship={ship} />
        </OperatorContext.Provider>
      </QueryClientProvider>,
    );

    await screen.findByRole("img", { name: /VNM-7 marked/ });
    const chips = container.querySelectorAll(".lcars-map__ship-chip");
    expect(chips).toHaveLength(1);
    expect(chips[0]?.textContent).toBe("VNM-7");
    expect(chips[0]?.classList.contains("is-picked")).toBe(true);
    expect(container.querySelectorAll(".lcars-map__waypoint-label")).toHaveLength(0);
  });
});
