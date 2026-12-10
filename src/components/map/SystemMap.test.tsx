import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { SelectionContext } from "../../context/SelectionContext";
import { agentService, type Ship } from "../../api/agentService";
import { navigationService, type SystemWaypointsResponse } from "../../api/navigationService";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { SystemMap } from "./SystemMap";

// Overview's map: a waypoint click opens its popover, a ship click selects the ship and opens its popover, a click on
// empty map closes the popover. (Written before the map was split into a canvas and a section, and green on both sides.)

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
};

const waypoints = {
  data: [
    { symbol: "X1-A-A1", type: "PLANET", x: 0, y: 0, traits: [{ symbol: "MARKETPLACE" }] },
    { symbol: "X1-A-B2", type: "MOON", x: 0, y: 0, orbits: "X1-A-A1", traits: [] },
    { symbol: "X1-A-C3", type: "GAS_GIANT", x: 120, y: 80, traits: [] },
  ],
} as unknown as SystemWaypointsResponse;

const ship = (symbol: string, waypoint: string) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: "X1-A",
      waypointSymbol: waypoint,
      status: "IN_ORBIT",
      flightMode: "CRUISE",
      route: {
        origin: { symbol: waypoint },
        destination: { symbol: waypoint },
        departureTime: "2099-01-01T00:00:00.000Z",
        arrival: "2099-01-01T01:00:00.000Z",
      },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40 },
  }) as unknown as Ship;

const select = vi.fn();

function mount(systemSymbol: string | null = "X1-A") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
          <SelectionContext.Provider value={{ selectedShipSymbol: null, setSelectedShipSymbol: select }}>
            <SystemMap systemSymbol={systemSymbol} />
          </SelectionContext.Provider>
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
}

/** The drawn waypoint group of a type, found by its sprite id (`wp-<TYPE>-<variant>`). */
function waypointGroup(container: HTMLElement, type: string): Element {
  const found = [...container.querySelectorAll(".lcars-map__waypoint")].find((g) =>
    g.querySelector("use")?.getAttribute("href")?.startsWith(`#wp-${type}-`),
  );
  if (!found) throw new Error(`no ${type} on the map`);
  return found;
}

function first(container: HTMLElement, selector: string): Element {
  const found = container.querySelector(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
}

beforeEach(() => {
  installMapSize();
  select.mockReset();
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  vi.spyOn(agentService, "getShips").mockResolvedValue([ship("S-1", "X1-A-C3")]);
});

afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("SystemMap (Overview's map)", () => {
  it("opens a waypoint's popover on a waypoint click, and closes it on a click on empty map", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });

    fireEvent.click(waypointGroup(container, "GAS_GIANT"));
    expect(screen.getByRole("heading", { name: "X1-A-C3" })).toBeTruthy();
    expect(screen.getByText("GAS_GIANT")).toBeTruthy();

    fireEvent.click(first(container, "svg.lcars-system-map__svg"));
    expect(screen.queryByRole("heading", { name: "X1-A-C3" })).toBeNull();
  });

  it("selects a ship and opens its popover on a ship click", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });

    fireEvent.click(first(container, ".lcars-map__ship"));

    expect(select).toHaveBeenCalledWith("S-1");
    expect(screen.getByRole("heading", { name: "S-1" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open ship" })).toBeTruthy();
  });

  it("shows one popover at a time: a ship click replaces the waypoint's", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });

    fireEvent.click(waypointGroup(container, "PLANET"));
    expect(screen.getByRole("heading", { name: "X1-A-A1" })).toBeTruthy();
    fireEvent.click(first(container, ".lcars-map__ship"));

    expect(screen.queryByRole("heading", { name: "X1-A-A1" })).toBeNull();
    expect(screen.getByRole("heading", { name: "S-1" })).toBeTruthy();
  });

  it("opens the same popovers from the keyboard (Enter on a waypoint, Space on a ship)", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });

    fireEvent.keyDown(screen.getByRole("button", { name: "X1-A-C3 · GAS_GIANT" }), { key: "Enter" });
    expect(screen.getByRole("heading", { name: "X1-A-C3" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "S-1 · in orbit" }), { key: " " });
    expect(select).toHaveBeenCalledWith("S-1");
    expect(screen.getByRole("heading", { name: "S-1" })).toBeTruthy();
  });

  it("draws the picked waypoint's ring and every ship's name chip, as every map does", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });
    expect(container.querySelectorAll(".lcars-map__ship-chip")).toHaveLength(1);
    expect(container.querySelector(".lcars-map__ring")).toBeNull();

    fireEvent.click(waypointGroup(container, "GAS_GIANT"));
    expect(waypointGroup(container, "GAS_GIANT").querySelector(".lcars-map__ring--waypoint")).not.toBeNull();
  });

  it("links to the System map section of its system, and has no link without a system", async () => {
    const { container, unmount } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    expect(screen.getByRole("link", { name: "Full map ›" }).getAttribute("href")).toBe("#/system/X1-A");
    unmount();
    mount(null);
    expect(screen.queryByRole("link", { name: "Full map ›" })).toBeNull();
  });

  it("keeps the zoom controls inside the canvas", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    expect(container.querySelector(".lcars-system-map__canvas .lcars-map__controls")).not.toBeNull();
  });
});
