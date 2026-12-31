import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Waypoint } from "../../api/navigationService";
import { MAP_FIT_PADDING, buildSystemLayout } from "../../map/systemLayout";
import { ZOOM_STEP, iconScreenSize, project } from "../../map/viewport";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { SystemCanvas } from "./SystemCanvas";

// The system's star at (0, 0): meta#591.

const waypoint = (symbol: string, type: string, x: number, y: number, orbits?: string) =>
  ({ symbol, type, x, y, traits: [], ...(orbits && { orbits }) }) as unknown as Waypoint;

// Not centred on the star, so (0, 0) is not the middle of the container.
const AROUND = [waypoint("X1-S-A", "PLANET", 100, 20), waypoint("X1-S-B", "ASTEROID", -20, -10), waypoint("X1-S-C", "MOON", 2, 1)];
// A place exactly on the star, with a moon (fanned out around it).
const CENTRED = [...AROUND, waypoint("X1-S-Z", "PLANET", 0, 0), waypoint("X1-S-Z1", "MOON", 0, 0, "X1-S-Z")];
const NONE = { ship: null, waypoint: null, destination: null };

function mount(props: Partial<React.ComponentProps<typeof SystemCanvas>> = {}) {
  return render(<SystemCanvas waypoints={AROUND} ships={[]} marks={NONE} onPick={() => undefined} starType="ORANGE_STAR" {...props} />);
}

function starOf(container: HTMLElement) {
  const stars = container.querySelectorAll(".lcars-map__star");
  expect(stars).toHaveLength(1);
  const el = stars[0] as SVGUseElement;
  const size = Number(el.getAttribute("width"));
  return { el, size, x: Number(el.getAttribute("x")) + size / 2, y: Number(el.getAttribute("y")) + size / 2, href: el.getAttribute("href") };
}

beforeEach(() => { installMapSize(); });
afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("SystemCanvas star", () => {
  const origin = () => project(buildSystemLayout(AROUND, { width: 960, height: 600, padding: MAP_FIT_PADDING }).fit, 0, 0);

  it("stands at (0, 0) of the game through the places' layout, drawn by the system's type", () => {
    const { container } = mount();
    const star = starOf(container);
    expect(star.x).toBeCloseTo(origin().x, 6);
    expect(star.y).toBeCloseTo(origin().y, 6);
    expect(star.size).toBeCloseTo(34, 6);
    expect(star.href).toBe("#star-ORANGE_STAR");
    expect(container.querySelector("symbol#star-ORANGE_STAR rect")).not.toBeNull();
  });

  it("is the neutral star while the type is not read", () => {
    const { container } = render(<SystemCanvas waypoints={AROUND} ships={[]} marks={NONE} />);
    expect(starOf(container).href).toBe("#star-UNKNOWN");
    expect(container.querySelector("symbol#star-UNKNOWN rect")).not.toBeNull();
  });

  it("stays on the origin while zooming, and grows as the bodies do", () => {
    const { container } = mount();
    for (let i = 0; i < 9; i += 1) fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const scale = ZOOM_STEP ** 9;
    const star = starOf(container);
    expect(star.x).toBeCloseTo(origin().x, 6);
    expect(star.y).toBeCloseTo(origin().y, 6);
    expect(star.size * scale).toBeCloseTo(iconScreenSize(34, scale), 6);
    expect(star.el.closest(".lcars-map__zoomed")).not.toBeNull();
  });

  it("lies under places, ships and labels, takes no pointer and no name, and holds no text", () => {
    const { container } = mount({ waypoints: CENTRED });
    const { el } = starOf(container);
    expect(el.getAttribute("pointer-events")).toBe("none");
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.textContent).toBe("");
    for (const layer of [".lcars-map__waypoints", ".lcars-map__ships", ".lcars-map__labels"]) {
      const over = container.querySelector(layer);
      if (!over) throw new Error(`no ${layer}`);
      expect(el.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    }
  });

  it("a click on it is a click on empty map, and a place on it can be picked", () => {
    const onPick = vi.fn();
    const { container } = mount({ waypoints: CENTRED, onPick });
    fireEvent.click(starOf(container).el);
    expect(onPick.mock.calls).toEqual([[null]]);
    onPick.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "X1-S-Z · PLANET" }));
    expect(onPick.mock.calls).toEqual([[{ kind: "waypoint", symbol: "X1-S-Z" }]]);
  });
});
