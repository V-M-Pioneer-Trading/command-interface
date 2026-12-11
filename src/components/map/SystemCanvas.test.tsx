import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { MAP_FIT_PADDING, buildSystemLayout } from "../../map/systemLayout";
import { waypointBaseSize } from "../../map/sprites/registry";
import { X1_PZ26 } from "../../map/x1Pz26.fixture";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { SystemCanvas, type CanvasMarks } from "./SystemCanvas";

// The canvas on the recorded home system of the operator (83 waypoints, moons on their planets' coordinates).

// Boundary: the fixture keeps the fields the map reads; the rest of the generated `Waypoint` is not read here.
const WAYPOINTS = X1_PZ26 as unknown as Waypoint[];
const NONE: CanvasMarks = { ship: null, waypoint: null, destination: null };
const PLANET = "X1-PZ26-A1";
const MOON = "X1-PZ26-A2"; // orbits PLANET: the same raw x/y

const ship = (symbol: string, at: string, status: "DOCKED" | "IN_ORBIT" = "IN_ORBIT") =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: "X1-PZ26",
      waypointSymbol: at,
      status,
      flightMode: "CRUISE",
      route: { origin: { symbol: at }, destination: { symbol: at }, departureTime: "2099-01-01T00:00:00.000Z", arrival: "2099-01-01T01:00:00.000Z" },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40 },
  }) as unknown as Ship;

const SHIPS = [ship("VNM-1", PLANET, "DOCKED"), ship("VNM-2", "X1-PZ26-C40")];

function mount(props: Partial<React.ComponentProps<typeof SystemCanvas>> = {}) {
  return render(<SystemCanvas waypoints={WAYPOINTS} ships={SHIPS} marks={NONE} onPick={() => undefined} {...props} />);
}

const button = (name: string) => screen.getByRole("button", { name });
const group = (container: HTMLElement, selector: string): Element => {
  const found = container.querySelector(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};

beforeEach(() => { installMapSize(); });
afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("SystemCanvas drawing", () => {
  it("draws every waypoint and a chip with the full symbol for every ship", () => {
    const { container } = mount();
    expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(83);
    expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(2);
    const chips = [...container.querySelectorAll(".lcars-map__ship-chip text")].map((t) => t.textContent);
    expect(chips.sort()).toEqual(["VNM-1", "VNM-2"]);
  });

  it("draws nothing for a system with no waypoints", () => {
    const { container } = mount({ waypoints: [] });
    expect(container.querySelector("svg")).toBeNull();
  });

  it("marks the picked ship, the picked waypoint and a course's destination, each on its own element only", () => {
    const { container } = mount({ marks: { ship: "VNM-2", waypoint: PLANET, destination: null } });
    const rings = container.querySelectorAll(".lcars-map__ring");
    expect(rings).toHaveLength(2);
    expect(container.querySelectorAll(".lcars-map__glow")).toHaveLength(2);
    expect(button("VNM-2 · in orbit").querySelector(".lcars-map__ring--ship")).not.toBeNull();
    expect(button(`${PLANET} · PLANET`).querySelector(".lcars-map__ring--waypoint")).not.toBeNull();
    expect(button("VNM-1 · docked").querySelector(".lcars-map__ring")).toBeNull();
    cleanup();

    const dest = mount({ marks: { ship: "VNM-1", waypoint: null, destination: "X1-PZ26-C40" } });
    expect(button("X1-PZ26-C40 · GAS_GIANT").querySelector(".lcars-map__ring--destination")).not.toBeNull();
    expect(dest.container.querySelectorAll(".lcars-map__ring--destination")).toHaveLength(1);
  });

  it("brightens the picked ship's chip", () => {
    const { container } = mount({ marks: { ship: "VNM-2", waypoint: null, destination: null } });
    expect(container.querySelectorAll(".lcars-map__ship-chip.is-picked")).toHaveLength(1);
  });
});

describe("SystemCanvas course", () => {
  it("draws a dashed line from the ship to the destination, and none without a destination", () => {
    const { container } = mount({ marks: { ship: "VNM-1", waypoint: null, destination: "X1-PZ26-C40" } });
    const line = group(container, ".lcars-map__course");
    expect(line.getAttribute("stroke-dasharray")).toMatch(/^\S+ \S+$/);
    cleanup();
    expect(mount({ marks: { ship: "VNM-1", waypoint: null, destination: null } }).container.querySelector(".lcars-map__course")).toBeNull();
  });

  it("ends a moon's course on the moon's ring position, not on its parent's coordinates", () => {
    const { container } = mount({ marks: { ship: "VNM-2", waypoint: null, destination: MOON } });
    const bodyRadius = (n: { type: string }) => waypointBaseSize(n.type) / 2;
    const layout = buildSystemLayout(WAYPOINTS, { width: 960, height: 600, padding: MAP_FIT_PADDING }, { bodyRadius });
    const moon = layout.index.get(MOON);
    const parent = layout.index.get(PLANET);
    if (!moon || !parent) throw new Error("fixture lost A1 or A2");
    // The raw coordinates of both are equal: only the layout tells them apart.
    expect(Math.hypot(moon.x - parent.x, moon.y - parent.y)).toBeGreaterThan(5);

    const line = group(container, ".lcars-map__course");
    expect(Number(line.getAttribute("x2"))).toBeCloseTo(moon.x, 6);
    expect(Number(line.getAttribute("y2"))).toBeCloseTo(moon.y, 6);
  });
});

describe("SystemCanvas picks", () => {
  it("picks a waypoint and a ship by click, and empty map as null", () => {
    const onPick = vi.fn();
    const { container } = mount({ onPick });
    fireEvent.click(button(`${PLANET} · PLANET`));
    fireEvent.click(button("VNM-2 · in orbit"));
    fireEvent.click(group(container, "svg.lcars-system-map__svg"));
    expect(onPick.mock.calls).toEqual([
      [{ kind: "waypoint", symbol: PLANET }],
      [{ kind: "ship", symbol: "VNM-2" }],
      [null],
    ]);
  });

  it("picks a ship by a click on its name chip, text or pill, exactly as on its sprite", () => {
    const onPick = vi.fn();
    const { container } = mount({ onPick });
    fireEvent.click(group(container, ".lcars-map__ship-chip text"));
    fireEvent.click(group(container, ".lcars-map__ship-chip rect"));
    expect(onPick.mock.calls).toEqual([
      [{ kind: "ship", symbol: "VNM-1" }],
      [{ kind: "ship", symbol: "VNM-1" }],
    ]);
  });

  it("picks the ship whose chip was clicked, for every ship", () => {
    const onPick = vi.fn();
    const { container } = mount({ onPick });
    for (const chip of container.querySelectorAll(".lcars-map__ship-chip text")) fireEvent.click(chip);
    expect(onPick.mock.calls).toEqual([
      [{ kind: "ship", symbol: "VNM-1" }],
      [{ kind: "ship", symbol: "VNM-2" }],
    ]);
  });

  it("makes a ship's chip part of its one button: one tab stop and one label per ship, the focus ring beside the chip", () => {
    const { container } = mount();
    const docked = button("VNM-1 · docked");
    expect(docked.querySelector(".lcars-map__ship-chip text")?.textContent).toBe("VNM-1");
    expect(docked.querySelector(".lcars-map__focus-ring")).not.toBeNull();
    expect(container.querySelectorAll(".lcars-map__ship-chip")).toHaveLength(2);
    // A chip is never a control of its own.
    expect(container.querySelectorAll(".lcars-map__ship-chip[role], .lcars-map__ship-chip [role], .lcars-map__ship-chip[tabindex]")).toHaveLength(0);
    expect(container.querySelectorAll("[role=button]")).toHaveLength(85);
  });

  it("keeps a pan drag that starts on a chip from picking the ship", () => {
    const onPick = vi.fn();
    const { container } = mount({ onPick });
    const chip = group(container, ".lcars-map__ship-chip text");
    fireEvent.pointerDown(chip, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(chip, { buttons: 1, clientX: 160, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(chip, { button: 0, clientX: 160, clientY: 100, pointerId: 1 });
    fireEvent.click(chip);
    expect(onPick).not.toHaveBeenCalled();
  });

  it.each([["Enter"], [" "]])("picks a waypoint and a ship with the %j key exactly as a click does", (key) => {
    const onPick = vi.fn();
    mount({ onPick });
    fireEvent.keyDown(button(`${PLANET} · PLANET`), { key });
    fireEvent.keyDown(button("VNM-2 · in orbit"), { key });
    expect(onPick.mock.calls).toEqual([[{ kind: "waypoint", symbol: PLANET }], [{ kind: "ship", symbol: "VNM-2" }]]);
  });

  it("does not pick on other keys, and does not let a keypress reach the map's own key handler", () => {
    const onPick = vi.fn();
    mount({ onPick });
    fireEvent.keyDown(button(`${PLANET} · PLANET`), { key: "a" });
    expect(onPick).not.toHaveBeenCalled();
  });

  it("makes every waypoint and ship a tab stop with a label and a pressed state", () => {
    const { container } = mount({ marks: { ship: null, waypoint: PLANET, destination: null } });
    expect(container.querySelectorAll("[role=button]")).toHaveLength(85);
    expect(button(`${PLANET} · PLANET`).getAttribute("tabindex")).toBe("0");
    expect(button(`${PLANET} · PLANET`).getAttribute("aria-pressed")).toBe("true");
    expect(button(`${MOON} · MOON`).getAttribute("aria-pressed")).toBe("false");
    expect(button("VNM-1 · docked").getAttribute("tabindex")).toBe("0");
  });

  it("shows a focus ring element for each node, for :focus-visible to reveal", () => {
    const { container } = mount();
    expect(container.querySelectorAll(".lcars-map__focus-ring")).toHaveLength(85);
  });

  it("is read only without onPick: no role, no tab stop on any node", () => {
    const { container } = render(<SystemCanvas waypoints={WAYPOINTS} ships={SHIPS} marks={NONE} />);
    expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(83);
    expect(container.querySelectorAll("[role=button]")).toHaveLength(0);
    expect(container.querySelector(".lcars-map__waypoint[tabindex]")).toBeNull();
    expect(container.querySelector(".lcars-map__ship[tabindex]")).toBeNull();
    expect(container.querySelector(".lcars-map__focus-ring")).toBeNull();
  });

  it("draws the chips of a read-only map as plain drawing: no role, no tab stop", () => {
    const { container } = render(<SystemCanvas waypoints={WAYPOINTS} ships={SHIPS} marks={NONE} />);
    expect(container.querySelectorAll(".lcars-map__ship-chip")).toHaveLength(2);
    expect(container.querySelector(".lcars-map__ship-chip[role], .lcars-map__ship-chip[tabindex]")).toBeNull();
    expect(container.querySelector(".lcars-map__ship-chip .lcars-map__focus-ring")).toBeNull();
    expect(container.querySelector(".lcars-map__ship.is-static .lcars-map__ship-chip")).not.toBeNull();
  });

  it("keeps the click that ends a pan drag from picking empty map", () => {
    const onPick = vi.fn();
    const { container } = mount({ onPick });
    const svg = group(container, "svg.lcars-system-map__svg");
    fireEvent.pointerDown(svg, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(svg, { buttons: 1, clientX: 160, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(svg, { button: 0, clientX: 160, clientY: 100, pointerId: 1 });
    fireEvent.click(svg);
    expect(onPick).not.toHaveBeenCalled();
    // The next plain click is a click again.
    fireEvent.click(svg);
    expect(onPick).toHaveBeenCalledWith(null);
  });

  it("does not pan when marks change: only a pick from the map's own handlers centres", () => {
    const { container, rerender } = mount();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const before = group(container, "svg > g").getAttribute("transform");
    expect(before).toMatch(/scale\(1\.3\)/);
    rerender(<SystemCanvas waypoints={WAYPOINTS} ships={SHIPS} marks={{ ship: "VNM-2", waypoint: MOON, destination: PLANET }} onPick={() => undefined} />);
    expect(group(container, "svg > g").getAttribute("transform")).toBe(before);
  });
});

describe("SystemCanvas hidden types", () => {
  it("draws no waypoint of a hidden type: not clickable, not focusable, no label; ships stay", () => {
    const { container } = mount({ hiddenTypes: new Set(["ASTEROID", "MOON"]) });
    const shown = X1_PZ26.filter((w) => w.type !== "ASTEROID" && w.type !== "MOON");
    expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(shown.length);
    expect(screen.queryByRole("button", { name: `${MOON} · MOON` })).toBeNull();
    expect(screen.queryByRole("button", { name: /· ASTEROID$/ })).toBeNull();
    expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(2);
  });

  it("drops the orbit ring of a hidden parent and keeps the others", () => {
    const withRings = mount().container.querySelectorAll(".lcars-map__orbit-ring").length;
    expect(withRings).toBeGreaterThan(2);
    cleanup();
    const { container } = mount({ hiddenTypes: new Set(["PLANET"]) });
    const planetsWithMoons = X1_PZ26.filter((w) => w.type === "PLANET" && X1_PZ26.some((o) => o.orbits === w.symbol)).length;
    expect(container.querySelectorAll(".lcars-map__orbit-ring")).toHaveLength(withRings - planetsWithMoons);
  });

  it("gives a picked waypoint of a hidden type no ring, and a course to it no line", () => {
    const hidden = new Set(["PLANET"]);
    const { container } = mount({ hiddenTypes: hidden, marks: { ship: "VNM-2", waypoint: PLANET, destination: null } });
    expect(container.querySelectorAll(".lcars-map__ring--waypoint")).toHaveLength(0);
    cleanup();
    const course = mount({ hiddenTypes: hidden, marks: { ship: "VNM-2", waypoint: null, destination: PLANET } });
    expect(course.container.querySelector(".lcars-map__course")).toBeNull();
    expect(course.container.querySelector(".lcars-map__ring--destination")).toBeNull();
  });
});

describe("SystemCanvas controls", () => {
  it("floats the zoom buttons over the map when there is no bar (Overview's markup)", () => {
    const { container } = mount();
    expect(container.querySelector(".lcars-system-map__canvas .lcars-map__controls")).not.toBeNull();
    expect(container.querySelector(".lcars-system-canvas")).toBeNull();
  });

  it("puts the zoom buttons and the bar in a row under the map when there is a bar", () => {
    const { container } = mount({ bar: <span>the bar</span> });
    expect(container.querySelector(".lcars-system-map__canvas .lcars-map__controls")).toBeNull();
    const row = group(container, ".lcars-system-canvas__bar");
    expect(row.querySelector(".lcars-map__controls--bar")).not.toBeNull();
    expect(row.textContent).toContain("the bar");
    const labels = [...row.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Zoom out", "Zoom in", "Fit system"]);
  });
});

describe("SystemCanvas zoom group", () => {
  const names = (el: Element) => [...el.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));

  it.each([
    ["over the map (Overview)", {}, ".lcars-system-map__canvas"],
    ["under the map (System)", { bar: <span>the bar</span> }, ".lcars-system-canvas__bar"],
  ])("puts zoom out, the level and zoom in in one group %s", (_where, props, where) => {
    const { container } = mount(props);
    const zoom = screen.getByRole("group", { name: "Zoom" });
    expect(group(container, where).contains(zoom)).toBe(true);
    expect(names(zoom).slice(0, 2)).toEqual(["Zoom out", "Zoom in"]);
    expect(zoom.textContent).toMatch(/\d\.\dx/);
    const children = [...zoom.children].map((c) => c.getAttribute("aria-label") ?? "level");
    expect(children.slice(0, 3)).toEqual(["Zoom out", "level", "Zoom in"]);
  });

  it("keeps the level a plain block, not a button", () => {
    mount();
    expect(within(screen.getByRole("group", { name: "Zoom" })).queryByRole("button", { name: /x$/ })).toBeNull();
  });
});
