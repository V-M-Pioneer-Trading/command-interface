import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { inBrowser } from "../../testing/inBrowser";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { SystemCanvas } from "./SystemCanvas";

// meta#579: everything a ship's big view draws is clear of its own name chip, and its drawn hull is where a click picks it.

const waypoint = (symbol: string, x: number) =>
  ({ symbol, type: "PLANET", x, y: 0, orbitals: [], traits: [], isUnderConstruction: false }) as unknown as Waypoint;
const WAYPOINTS = [waypoint("X1-DV-A1", -40), waypoint("X1-DV-B7", 40)];
const parts = (...symbols: string[]) => symbols.map((symbol) => ({ symbol }));
const FIT = {
  mounts: parts("MOUNT_MINING_LASER_II", "MOUNT_SURVEYOR_II", "MOUNT_SENSOR_ARRAY_II", "MOUNT_GAS_SIPHON_II", "MOUNT_TURRET_I"),
  modules: parts("MODULE_CARGO_HOLD_III", "MODULE_CARGO_HOLD_I", "MODULE_WARP_DRIVE_I", "MODULE_SHIELD_GENERATOR_I"),
};
const ship = (symbol: string, frame: string, nav: object) =>
  ({ symbol, registration: { role: "COMMAND" }, nav: { systemSymbol: "X1-DV", ...nav }, frame: { symbol: frame }, ...FIT }) as unknown as Ship;
const hour = 3_600_000;
const SHIPS = [
  ship("RADOMSKY-1", "FRAME_FRIGATE", { waypointSymbol: "X1-DV-A1", status: "DOCKED" }),
  // Half way from A1 to B7, heading east, over empty space.
  ship("RADOMSKY-2", "FRAME_MYSTERY", {
    waypointSymbol: "X1-DV-B7",
    status: "IN_TRANSIT",
    route: {
      origin: { symbol: "X1-DV-A1" },
      destination: { symbol: "X1-DV-B7" },
      departureTime: new Date(Date.now() - hour).toISOString(),
      arrival: new Date(Date.now() + hour).toISOString(),
    },
  }),
];

/** The map with `picked` picked, at the fit and zoomed past 6x. */
function maps(picked: string): string[] {
  const { container, unmount } = render(
    <SystemCanvas waypoints={WAYPOINTS} ships={SHIPS} marks={{ ship: picked, waypoint: null, destination: null }} onPick={() => undefined} />,
  );
  const map = () => container.querySelector(".lcars-system-map__svg")?.outerHTML ?? "";
  const atFit = map();
  const zoomIn = screen.getByRole("button", { name: "Zoom in" });
  while (Number.parseFloat(screen.getByText(/^[\d.]+x$/).textContent) < 6) fireEvent.click(zoomIn);
  const near = map();
  unmount();
  return [atFit, near];
}

interface Measured {
  /** Px² of each ship's chip that lie over its own painted cells. */
  covered: Record<string, number>;
  /** What a click on each end of a ship's own drawing lands on: the symbol of a ship or place, or "map". */
  hits: Record<string, string[]>;
}

/** Runs in the browser, over maps in `#map0`, `#map1`, … */
const MEASURE = `
for (const box of document.querySelectorAll("body > div")) {
  const covered = {}, hits = {};
  const owner = (hit) => hit?.closest("[data-ship-hull]")?.getAttribute("data-ship-hull")
    ?? hit?.closest("[role=button]")?.getAttribute("aria-label").split(" · ")[0] ?? "map";
  box.scrollIntoView();
  const frame = box.querySelector("svg").getBoundingClientRect();
  for (const group of box.querySelectorAll(".lcars-map__ship")) {
    const name = group.getAttribute("aria-label").split(" · ")[0];
    const use = group.querySelector(":scope > g > use");
    const symbol = document.getElementById(use.getAttribute("href").slice(1));
    const cell = use.width.baseVal.value / symbol.viewBox.baseVal.width;
    const matrix = use.parentNode.getScreenCTM();
    const cells = [...symbol.querySelectorAll("rect")].map((rect) => {
      const at = (dx, dy) => new DOMPoint(
        use.x.baseVal.value + (rect.x.baseVal.value + dx * rect.width.baseVal.value) * cell,
        use.y.baseVal.value + (rect.y.baseVal.value + dy * rect.height.baseVal.value) * cell,
      ).matrixTransform(matrix);
      const corners = [at(0, 0), at(1, 1)], middle = at(0.5, 0.5);
      return {
        left: Math.min(...corners.map((p) => p.x)), right: Math.max(...corners.map((p) => p.x)),
        top: Math.min(...corners.map((p) => p.y)), bottom: Math.max(...corners.map((p) => p.y)),
        x: middle.x, y: middle.y,
      };
    });
    const pill = group.querySelector(".lcars-map__ship-chip rect").getBoundingClientRect();
    covered[name] = cells.reduce((sum, c) => sum +
      Math.max(0, Math.min(c.right, pill.right) - Math.max(c.left, pill.left)) *
      Math.max(0, Math.min(c.bottom, pill.bottom) - Math.max(c.top, pill.top)), 0);
    // Only the big view (drawn over its own hit shape) is larger than the small ship's circle.
    if (!box.querySelector('[data-ship-hull="' + name + '"]')) continue;
    const by = (key, sign) => cells.reduce((best, c) => (sign * c[key] > sign * best[key] ? c : best));
    hits[name] = [by("x", -1), by("x", 1), by("y", -1), by("y", 1)]
      .filter((c) => c.x > frame.left && c.x < frame.right && c.y > frame.top && c.y < frame.bottom)
      .map((c) => owner(document.elementFromPoint(c.x, c.y)));
  }
  const places = [...box.querySelectorAll("[role=button]")].filter((node) => !node.matches(".lcars-map__ship"));
  for (const node of places) {
    const r = node.getBoundingClientRect();
    if (r.x > frame.left && r.right < frame.right) hits[node.getAttribute("aria-label").split(" · ")[0]] = [owner(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))];
  }
  out[box.id] = { covered, hits };
}`;

beforeEach(() => { installMapSize(); });
afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("a ship's big view, in a real browser", () => {
  it("is never under its own chip, and a click on it is a click on that ship", { timeout: 90_000 }, () => {
    const rendered = [...maps("RADOMSKY-1"), ...maps("RADOMSKY-2")];
    uninstallMapSize();
    const measured = inBrowser(rendered.map((map, i) => `<div id="map${String(i)}">${map}</div>`).join(""), MEASURE) as Record<string, Measured>;

    expect(Object.keys(measured)).toHaveLength(4);
    for (const [map, { covered, hits }] of Object.entries(measured)) {
      for (const [name, area] of Object.entries(covered)) expect.soft(area, `${map}: chip of ${name} over its ship, px²`).toBeLessThan(0.5);
      for (const [name, hit] of Object.entries(hits)) expect.soft(hit, `${map}: clicks on ${name}`).toEqual(hit.map(() => name));
    }
    // Both ships' drawings were clicked, and the places beside them.
    const clicked = new Set(Object.values(measured).flatMap(({ hits }) => Object.keys(hits)));
    expect([...clicked].sort()).toEqual(expect.arrayContaining(["RADOMSKY-1", "RADOMSKY-2"]));
  });
});
