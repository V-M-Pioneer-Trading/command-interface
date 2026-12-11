import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import type { Ship } from "../../api/agentService";
import { navigationService, type SystemWaypointsResponse, type Waypoint } from "../../api/navigationService";
import { buildSystemLayout } from "../../map/systemLayout";
import { waypointBaseSize } from "../../map/sprites/registry";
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

  describe("transit line (meta#260)", () => {
    const T0 = Date.parse("2030-01-01T00:00:00.000Z");
    const DURATION = 1_000_000;
    const flying = {
      ...ship,
      nav: {
        ...ship.nav,
        status: "IN_TRANSIT",
        route: { origin: { symbol: "X1-PZ26-A1" }, destination: { symbol: "X1-PZ26-C40" }, departureTime: new Date(T0).toISOString(), arrival: new Date(T0 + DURATION).toISOString() },
      },
    } as unknown as Ship;
    const mountAt = async (p: number) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(T0 + p * DURATION);
      vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue({ data: X1_PZ26 } as unknown as SystemWaypointsResponse);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const view = render(
        <QueryClientProvider client={client}>
          <OperatorContext.Provider value={operator}>
            <ShipMiniMap ship={flying} />
          </OperatorContext.Provider>
        </QueryClientProvider>,
      );
      await vi.waitFor(() => { expect(screen.getByRole("img", { name: /VNM-7 marked/ })).toBeTruthy(); });
      return view.container;
    };
    const spriteAt = (c: HTMLElement) => {
      const m = /translate\(([-\d.e]+), ([-\d.e]+)\)/.exec(c.querySelector(".lcars-map__ship")?.getAttribute("transform") ?? "");
      return { x: Number(m?.[1]), y: Number(m?.[2]) };
    };

    afterEach(() => { vi.useRealTimers(); });

    it("starts the line at the ship's drawn position, not at its origin, and ends it at the destination", async () => {
      const c = await mountAt(0.5);
      const line = c.querySelector(".lcars-map__transit-path");
      const pos = spriteAt(c);
      expect(Number(line?.getAttribute("x1"))).toBeCloseTo(pos.x, 6);
      expect(Number(line?.getAttribute("y1"))).toBeCloseTo(pos.y, 6);
      const node = buildSystemLayout(X1_PZ26 as unknown as Waypoint[], { width: 320, height: 260, padding: 24 }, { bodyRadius: (n) => waypointBaseSize(n.type) / 2 }).index.get("X1-PZ26-C40");
      expect(Number(line?.getAttribute("x2"))).toBeCloseTo(node?.x ?? NaN, 6);
      expect(Number(line?.getAttribute("y2"))).toBeCloseTo(node?.y ?? NaN, 6);
    });

    it("draws no line once the ship has arrived", async () => {
      const c = await mountAt(1);
      expect(c.querySelector(".lcars-map__transit-path")).toBeNull();
    });
  });
});
