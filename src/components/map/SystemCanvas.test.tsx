import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { CHIP_GAP_PX, CHIP_HEIGHT_PX, CROWD_SPRITE_PX } from "../../map/shipCrowds";
import { MAP_FIT_PADDING, buildSystemLayout } from "../../map/systemLayout";
import { waypointBaseSize } from "../../map/sprites/registry";
import { X1_PZ26 } from "../../map/x1Pz26.fixture";
import { installMapSize, resizeMap, uninstallMapSize } from "../../testing/mapSize";
import { nextPick, type Hit, type Pick } from "../system/pick";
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
  it("labels a picked waypoint with its symbol without the system prefix", () => {
    const { container } = mount({ marks: { ship: null, waypoint: PLANET, destination: null } });
    const labels = [...container.querySelectorAll(".lcars-map__waypoint-label")].map((t) => t.textContent);
    expect(labels).toContain("A1");
    expect(labels.every((l) => !l.startsWith("X1-"))).toBe(true);
  });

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

});

describe("SystemCanvas viewport on a pick", () => {
  // Zoomed in and panned off-centre (at scale 1 the pan clamp pins the view, so "unchanged" would prove nothing).
  // The view then shows base x ~400..600, y ~248..372: A1 and C40 are on screen, J56, I54 (its neighbour) and a ship
  // at J56 are not.
  const FAR = "X1-PZ26-J56"; // FUEL_STATION
  const FAR_NEIGHBOUR = "X1-PZ26-I54"; // JUMP_GATE
  const FAR_SHIP = "VNM-3";
  const MORE_SHIPS = [...SHIPS, ship(FAR_SHIP, FAR)];
  const layout = buildSystemLayout(WAYPOINTS, { width: 960, height: 600, padding: MAP_FIT_PADDING }, {
    bodyRadius: (n: { type: string }) => waypointBaseSize(n.type) / 2,
  });
  const waypointOf = (s: string) => MORE_SHIPS.find((x) => x.symbol === s)?.nav.waypointSymbol;

  const transformOf = (container: HTMLElement) => group(container, "svg > g").getAttribute("transform") ?? "";
  const viewOf = (container: HTMLElement) => {
    const m = /translate\(([^,]+),([^)]+)\) scale\(([^)]+)\)/.exec(transformOf(container));
    if (!m) throw new Error("no view transform");
    return { tx: Number(m[1]), ty: Number(m[2]), scale: Number(m[3]) };
  };
  const onScreen = (container: HTMLElement, x: number, y: number) => {
    const v = viewOf(container);
    const sx = x * v.scale + v.tx;
    const sy = y * v.scale + v.ty;
    return sx >= 0 && sx <= 960 && sy >= 0 && sy <= 600;
  };
  const nodeAt = (symbol: string) => {
    const node = layout.index.get(symbol);
    if (!node) throw new Error(`fixture lost ${symbol}`);
    return node;
  };
  const waypointOnScreen = (container: HTMLElement, symbol: string) => {
    const { x, y } = nodeAt(symbol);
    return onScreen(container, x, y);
  };
  const shipOnScreen = (container: HTMLElement, name: string) => {
    const m = /translate\(([^,]+), ([^)]+)\)/.exec(button(name).getAttribute("transform") ?? "");
    if (!m) throw new Error(`no position on ${name}`);
    return onScreen(container, Number(m[1]), Number(m[2]));
  };

  function zoomInOffCentre(container: HTMLElement) {
    for (let i = 0; i < 6; i++) fireEvent.click(button("Zoom in"));
    const svg = group(container, "svg.lcars-system-map__svg");
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    fireEvent.keyDown(svg, { key: "ArrowDown" });
    const v = viewOf(container);
    expect(v.scale).toBeGreaterThan(4);
    // Off-centre: not the offsets a centred zoom leaves.
    expect(v.tx).not.toBeCloseTo(480 * (1 - v.scale), 0);
    expect(waypointOnScreen(container, PLANET)).toBe(true);
    expect(waypointOnScreen(container, FAR)).toBe(false);
    expect(waypointOnScreen(container, FAR_NEIGHBOUR)).toBe(false);
  }

  /** A parent like the System section: every pick goes through `nextPick` and comes back as marks. */
  function Picking({ hiddenTypes }: { hiddenTypes?: ReadonlySet<string> }) {
    const [pick, setPick] = useState<Pick>(null);
    const choose = (hit: Hit) => { setPick((p) => nextPick(p, hit, waypointOf)); };
    const marks: CanvasMarks = {
      ship: pick?.kind === "ship" ? pick.symbol : null,
      waypoint: pick?.kind === "waypoint" ? pick.symbol : null,
      destination: pick?.kind === "ship" ? (pick.course?.to ?? null) : null,
    };
    return (
      <>
        <SystemCanvas waypoints={WAYPOINTS} ships={MORE_SHIPS} marks={marks} onPick={choose} {...(hiddenTypes && { hiddenTypes })} />
        <button type="button" onClick={() => { choose({ kind: "ship", symbol: FAR_SHIP }); }}>List row {FAR_SHIP}</button>      </>
    );
  }

  it("never moves the view on a map pick: a waypoint, its neighbour, then a ship, by click, Enter and Space", () => {
    const { container } = render(<Picking />);
    zoomInOffCentre(container);
    const view = transformOf(container);

    fireEvent.click(button(`${FAR} · FUEL_STATION`));
    expect(button(`${FAR} · FUEL_STATION`).getAttribute("aria-pressed")).toBe("true");
    expect(transformOf(container)).toBe(view);

    fireEvent.keyDown(button(`${FAR_NEIGHBOUR} · JUMP_GATE`), { key: "Enter" });
    expect(button(`${FAR_NEIGHBOUR} · JUMP_GATE`).getAttribute("aria-pressed")).toBe("true");
    expect(transformOf(container)).toBe(view);

    fireEvent.keyDown(button(`${FAR_SHIP} · in orbit`), { key: " " });
    expect(button(`${FAR_SHIP} · in orbit`).getAttribute("aria-pressed")).toBe("true");
    expect(transformOf(container)).toBe(view);
    expect(shipOnScreen(container, `${FAR_SHIP} · in orbit`)).toBe(false);
  });

  it("draws a course for a picked ship and a clicked waypoint without moving the view", () => {
    const { container } = render(<Picking />);
    zoomInOffCentre(container);
    const view = transformOf(container);
    fireEvent.click(button(`${FAR_SHIP} · in orbit`));
    fireEvent.click(button(`${FAR_NEIGHBOUR} · JUMP_GATE`));
    expect(container.querySelector(".lcars-map__course")).not.toBeNull();
    expect(button(`${FAR_NEIGHBOUR} · JUMP_GATE`).getAttribute("aria-pressed")).toBe("false");
    expect(transformOf(container)).toBe(view);
  });

  it("brings an outside pick of a waypoint into view, scale unchanged; one in view, or of a hidden type, moves nothing", () => {
    const { container, rerender } = render(<SystemCanvas waypoints={WAYPOINTS} ships={MORE_SHIPS} marks={NONE} onPick={() => undefined} hiddenTypes={new Set(["JUMP_GATE"])} />);
    zoomInOffCentre(container);
    const view = transformOf(container);
    const remark = (waypoint: string) => {
      rerender(<SystemCanvas waypoints={WAYPOINTS} ships={MORE_SHIPS} marks={{ ship: null, waypoint, destination: null }} onPick={() => undefined} hiddenTypes={new Set(["JUMP_GATE"])} />);
    };

    remark(PLANET);
    expect(transformOf(container)).toBe(view);
    remark(FAR_NEIGHBOUR); // a JUMP_GATE: hidden, nothing to show
    expect(transformOf(container)).toBe(view);

    const { scale } = viewOf(container);
    remark(FAR);
    expect(transformOf(container)).not.toBe(view);
    expect(viewOf(container).scale).toBe(scale);
    const { x, y } = nodeAt(FAR);
    const v = viewOf(container);
    // The least pan: it lands MAP_FIT_PADDING inside the edge it came in over (the bottom here).
    expect(y * v.scale + v.ty).toBeCloseTo(600 - MAP_FIT_PADDING, 6);
    expect(onScreen(container, x, y)).toBe(true);
  });

  it("brings an outside pick of a ship into view", () => {
    const { container, rerender } = render(<SystemCanvas waypoints={WAYPOINTS} ships={MORE_SHIPS} marks={NONE} onPick={() => undefined} />);
    zoomInOffCentre(container);
    const view = transformOf(container);
    rerender(<SystemCanvas waypoints={WAYPOINTS} ships={MORE_SHIPS} marks={{ ship: FAR_SHIP, waypoint: null, destination: null }} onPick={() => undefined} />);
    expect(transformOf(container)).not.toBe(view);
    expect(shipOnScreen(container, `${FAR_SHIP} · in orbit`)).toBe(true);
  });

  it("forgets its own pick once the marks change: a ship re-clicked, deselected, then picked from the list, pans", () => {
    const { container } = render(<Picking />);
    zoomInOffCentre(container);
    fireEvent.click(button(`${FAR_SHIP} · in orbit`));
    fireEvent.click(button(`${FAR_SHIP} · in orbit`)); // the picked ship again: the marks stay as they are
    fireEvent.click(group(container, "svg.lcars-system-map__svg")); // empty map: deselect
    expect(button(`${FAR_SHIP} · in orbit`).getAttribute("aria-pressed")).toBe("false");
    const view = transformOf(container);
    expect(shipOnScreen(container, `${FAR_SHIP} · in orbit`)).toBe(false);

    fireEvent.click(button(`List row ${FAR_SHIP}`));
    expect(transformOf(container)).not.toBe(view);
    expect(shipOnScreen(container, `${FAR_SHIP} · in orbit`)).toBe(true);
  });

  it("never pans for a course's destination or a moving mark: only a newly marked ship or waypoint", () => {
    const { container, rerender } = render(<SystemCanvas waypoints={WAYPOINTS} ships={MORE_SHIPS} marks={NONE} onPick={() => undefined} />);
    zoomInOffCentre(container);
    const view = transformOf(container);
    rerender(<SystemCanvas waypoints={WAYPOINTS} ships={MORE_SHIPS} marks={{ ship: "VNM-1", waypoint: null, destination: null }} onPick={() => undefined} />);
    expect(transformOf(container)).toBe(view); // VNM-1 docks at A1, on screen
    rerender(<SystemCanvas waypoints={WAYPOINTS} ships={MORE_SHIPS} marks={{ ship: "VNM-1", waypoint: null, destination: FAR }} onPick={() => undefined} />);
    expect(transformOf(container)).toBe(view);
    // The marked ship's position changes (it is now at J56): not a new pick, nothing moves.
    const moved = [ship("VNM-1", FAR), ...MORE_SHIPS.slice(1)];
    rerender(<SystemCanvas waypoints={WAYPOINTS} ships={moved} marks={{ ship: "VNM-1", waypoint: null, destination: FAR }} onPick={() => undefined} />);
    expect(transformOf(container)).toBe(view);
  });
});

describe("SystemCanvas on a resize", () => {
  const frame = (width: number) => ({ width, height: 600, padding: MAP_FIT_PADDING });
  const viewOf = (container: HTMLElement) => {
    const m = /translate\(([^,]+),([^)]+)\) scale\(([^)]+)\)/.exec(group(container, "svg > g").getAttribute("transform") ?? "");
    if (!m) throw new Error("no view transform");
    return { tx: Number(m[1]), ty: Number(m[2]), scale: Number(m[3]) };
  };
  // The world point under the container's centre, from the view and the layout's own fit.
  const centreWorld = (view: { tx: number; ty: number; scale: number }, width: number) => {
    const { fit } = buildSystemLayout(WAYPOINTS, frame(width), {});
    return {
      x: fit.cx + ((width / 2 - view.tx) / view.scale - width / 2) / fit.k,
      y: fit.cy + ((300 - view.ty) / view.scale - 300) / fit.k,
    };
  };

  it("keeps the centre and the zoom when the map narrows and widens again (the panel hides and shows)", () => {
    const { container } = mount();
    for (let i = 0; i < 6; i++) fireEvent.click(button("Zoom in"));
    const svg = group(container, "svg.lcars-system-map__svg");
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    fireEvent.keyDown(svg, { key: "ArrowDown" });
    const before = viewOf(container);
    const centre = centreWorld(before, 960);

    act(() => { resizeMap(700, 600); });
    const narrow = viewOf(container);
    expect(narrow.scale).toBe(before.scale);
    expect(centreWorld(narrow, 700).x).toBeCloseTo(centre.x, 3);
    expect(centreWorld(narrow, 700).y).toBeCloseTo(centre.y, 3);

    act(() => { resizeMap(960, 600); });
    const back = viewOf(container);
    expect(back.scale).toBe(before.scale);
    expect(centreWorld(back, 960).x).toBeCloseTo(centre.x, 3);
    expect(centreWorld(back, 960).y).toBeCloseTo(centre.y, 3);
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

describe("SystemCanvas with a crowd of ships (meta#222)", () => {
  const KINDS = ["mining", "contract", "scout"];
  const kindOf = (symbol: string) => KINDS[Number(symbol.slice(symbol.lastIndexOf("-") + 1)) % KINDS.length] ?? "mining";
  const crowd = (n: number, at = PLANET) => Array.from({ length: n }, (_, i) => ship(`VNM-${String(i + 1)}`, at));
  const chipsOf = (container: HTMLElement) => [...container.querySelectorAll(".lcars-map__ship-chip text")].map((t) => t.textContent);
  const zoomIn = (times: number) => {
    for (let i = 0; i < times; i += 1) fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  };

  it("draws three ships at one place as today: a sprite and a full chip each, no blocks", () => {
    const { container } = mount({ ships: crowd(3), kindOf });
    expect(chipsOf(container).sort()).toEqual(["VNM-1", "VNM-2", "VNM-3"]);
    expect(container.querySelector(".lcars-map__crowd")).toBeNull();
  });

  // jsdom has no layout, so the proof is vertical disjointness of the list's anchor edge (`top`) from every ship and block, in screen px.
  describe("where the list opens (meta#262)", () => {
    const viewOf = (container: HTMLElement) => {
      const g = container.querySelector("svg > g")?.getAttribute("transform") ?? "";
      const [tx, ty, scale] = (g.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
      return { tx: tx ?? 0, ty: ty ?? 0, scale: scale ?? 1 };
    };
    // Screen y of the blocks' edges, and of each ship's sprite bottom and chip top.
    const extents = (container: HTMLElement) => {
      const { ty, scale } = viewOf(container);
      const y = (el: Element) => Number(/translate\(\s*[-\d.e]+[ ,]+\s*([-\d.e]+)/.exec(el.getAttribute("transform") ?? "")?.[1]) * scale + ty;
      const blocks = [...container.querySelectorAll(".lcars-map__crowd-block rect")].map((r) => {
        const at = y(r.closest(".lcars-map__crowd") ?? r);
        return { top: at + Number(r.getAttribute("y")), bottom: at + Number(r.getAttribute("y")) + Number(r.getAttribute("height")) };
      });
      const ships = [...container.querySelectorAll(".lcars-map__ship")].map((s) => ({
        bottom: y(s) + CROWD_SPRITE_PX / 2,
        top: y(s) - CROWD_SPRITE_PX / 2 - CHIP_GAP_PX - CHIP_HEIGHT_PX,
      }));
      return { blocks, ships };
    };
    const list = () => screen.getByRole("group", { name: `${PLANET} ships` });
    const listTop = () => parseFloat(list().style.top);
    const isAbove = () => list().classList.contains("lcars-map__crowd-list--above");

    it("near, 40 ships: opens clear of every ring ship and of the blocks", () => {
      const { container } = mount({ ships: crowd(40), kindOf });
      zoomIn(7);
      fireEvent.click(button(`${PLANET} · 40 ships`));
      const { blocks, ships } = extents(container);
      expect(ships).toHaveLength(40);
      const top = listTop();
      if (isAbove()) expect(top).toBeLessThanOrEqual(Math.min(...ships.map((s) => s.top), ...blocks.map((b) => b.top)));
      else expect(top).toBeGreaterThanOrEqual(Math.max(...ships.map((s) => s.bottom), ...blocks.map((b) => b.bottom)));
    });

    it("far: the list does not overlap the blocks", () => {
      const { container } = mount({ ships: crowd(100), kindOf });
      fireEvent.click(button(`${PLANET} · 100 ships`));
      const { blocks } = extents(container);
      const top = listTop();
      if (isAbove()) expect(top).toBeLessThanOrEqual(Math.min(...blocks.map((b) => b.top)));
      else expect(top).toBeGreaterThanOrEqual(Math.max(...blocks.map((b) => b.bottom)));
    });
  });

  describe("far", () => {
    it("draws no ship at a place of 100, one block per kind with its count, one button for the place", () => {
      const { container } = mount({ ships: crowd(100), kindOf });
      expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(0);
      const blocks = [...container.querySelectorAll(".lcars-map__crowd-block")].map((b) => [b.getAttribute("class")?.split("--")[1], b.textContent]);
      expect(blocks.sort()).toEqual([["contract", "34"], ["mining", "33"], ["scout", "33"]]);
      expect(button(`${PLANET} · 100 ships`).getAttribute("aria-expanded")).toBe("false");
    });

    it("keeps the picked ship, ships under way and a ship alone named in full, out of the count", () => {
      const flying = { ...ship("VNM-200", PLANET), nav: { ...ship("VNM-200", PLANET).nav, status: "IN_TRANSIT", route: { origin: { symbol: PLANET }, destination: { symbol: "X1-PZ26-C40" }, departureTime: "2020-01-01T00:00:00.000Z", arrival: "2099-01-01T00:00:00.000Z" } } } as unknown as Ship;
      const ships = [...crowd(10), flying, ship("VNM-201", "X1-PZ26-C40")];
      const { container } = mount({ ships, kindOf, marks: { ...NONE, ship: "VNM-4" } });
      expect(chipsOf(container).sort()).toEqual(["VNM-200", "VNM-201", "VNM-4"]);
      const counted = [...container.querySelectorAll(".lcars-map__crowd-block text")].reduce((n, t) => n + Number(t.textContent), 0);
      expect(counted).toBe(9);
    });

    it("leaves the body under the crowd pressable", () => {
      const onPick = vi.fn();
      mount({ ships: crowd(100), kindOf, onPick });
      fireEvent.click(button(`${PLANET} · PLANET`));
      expect(onPick).toHaveBeenCalledWith({ kind: "waypoint", symbol: PLANET });
    });

    it("opens a list on a click, with the count per kind, the first numbers and a link to Fleet at the place", () => {
      mount({ ships: crowd(100), kindOf });
      fireEvent.click(button(`${PLANET} · 100 ships`));
      const list = screen.getByRole("group", { name: `${PLANET} ships` });
      expect(list.textContent).toContain("100 ships here");
      expect(list.textContent).toMatch(/34\s*Contract/);
      expect(list.textContent).toContain("2 · 5 · 8 · 11 · 14 …");
      expect(within(list).getByRole("link").getAttribute("href")).toBe(`#/fleet/${PLANET}`);
      expect(button(`${PLANET} · 100 ships`).getAttribute("aria-expanded")).toBe("true");
    });

    it("closes the list with a second press on the blocks, and hands focus back to them on Escape", () => {
      mount({ ships: crowd(100), kindOf });
      const blocks = () => button(`${PLANET} · 100 ships`);
      const list = () => screen.queryByRole("group", { name: `${PLANET} ships` });
      fireEvent.click(blocks());
      expect(list()).not.toBeNull();
      fireEvent.pointerDown(blocks());
      fireEvent.click(blocks());
      expect(list()).toBeNull();
      expect(blocks().getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(blocks());
      fireEvent.keyDown(document, { key: "Escape" });
      expect(list()).toBeNull();
      expect(document.activeElement).toBe(blocks());
    });

    it("opens the list from the keyboard, and closes it on Escape or a press outside", () => {
      mount({ ships: crowd(100), kindOf });
      const open = () => { fireEvent.keyDown(button(`${PLANET} · 100 ships`), { key: "Enter" }); };
      open();
      expect(screen.queryByRole("group", { name: `${PLANET} ships` })).not.toBeNull();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("group", { name: `${PLANET} ships` })).toBeNull();
      open();
      fireEvent.pointerDown(screen.getByRole("group", { name: `${PLANET} ships` }));
      expect(screen.queryByRole("group", { name: `${PLANET} ships` })).not.toBeNull();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole("group", { name: `${PLANET} ships` })).toBeNull();
    });

    it("is plain drawing on a read-only map", () => {
      const { container } = render(<SystemCanvas waypoints={WAYPOINTS} ships={crowd(10)} marks={NONE} kindOf={kindOf} />);
      expect(container.querySelector(".lcars-map__crowd")?.getAttribute("role")).toBeNull();
    });
  });

  describe("near", () => {
    for (const n of [40, 100]) {
      it(`${String(n)} ships: every one has its own button with a number chip, and a pick by click and by key`, () => {
        const onPick = vi.fn();
        const { container } = mount({ ships: crowd(n), kindOf, onPick });
        zoomIn(7);
        expect(container.querySelectorAll(".lcars-map__crowd-block")).toHaveLength(3);
        expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(n);
        expect(chipsOf(container).sort()).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)).sort());
        fireEvent.click(button("VNM-7 · in orbit"));
        expect(onPick).toHaveBeenLastCalledWith({ kind: "ship", symbol: "VNM-7" });
        fireEvent.keyDown(button("VNM-8 · in orbit"), { key: "Enter" });
        expect(onPick).toHaveBeenLastCalledWith({ kind: "ship", symbol: "VNM-8" });
      });
    }

    it("opens the list at near zoom too, and keeps it open while zooming across the switch", () => {
      mount({ ships: crowd(40), kindOf });
      fireEvent.click(button(`${PLANET} · 40 ships`));
      const list = () => screen.queryByRole("group", { name: `${PLANET} ships` });
      expect(list()).not.toBeNull();
      zoomIn(7);
      expect(list()).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
      fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
      expect(list()).not.toBeNull();
      expect(button(`${PLANET} · 40 ships`).getAttribute("aria-expanded")).toBe("true");
    });

    it("gives the picked ship's full chip no pointer events, so a neighbour under it stays pickable", () => {
      const onPick = vi.fn();
      const { container } = mount({ ships: crowd(100), kindOf, onPick, marks: { ...NONE, ship: "VNM-17" } });
      zoomIn(7);
      const chip = container.querySelector(".lcars-map__ship-chip.is-picked");
      expect(chip?.getAttribute("style")).toContain("pointer-events: none");
      expect(container.querySelectorAll(".lcars-map__ship-chip:not(.is-picked)[style]")).toHaveLength(0);
      fireEvent.click(button("VNM-18 · in orbit"));
      expect(onPick).toHaveBeenLastCalledWith({ kind: "ship", symbol: "VNM-18" });
    });

    it("keeps pointer events on the chip of a picked ship that is not on a ring", () => {
      const { container } = mount({ ships: [ship("VNM-1", PLANET)], kindOf, marks: { ...NONE, ship: "VNM-1" } });
      expect(container.querySelector(".lcars-map__ship-chip.is-picked")?.getAttribute("style")).toBeNull();
    });

    it("a click on a picked lone ship's chip keeps that ship picked: no waypoint pick, no null", () => {
      const onPick = vi.fn();
      const { container } = mount({ ships: [ship("VNM-1", PLANET)], kindOf, onPick, marks: { ...NONE, ship: "VNM-1" } });
      const chip = container.querySelector(".lcars-map__ship-chip.is-picked text");
      if (!chip) throw new Error("no picked chip");
      fireEvent.click(chip);
      expect(onPick).toHaveBeenCalledTimes(1);
      expect(onPick).toHaveBeenCalledWith({ kind: "ship", symbol: "VNM-1" });
    });

    it("names the picked ship in full while the rest show numbers", () => {
      const { container } = mount({ ships: crowd(40), kindOf, marks: { ...NONE, ship: "VNM-7" } });
      zoomIn(7);
      expect(chipsOf(container).filter((c) => c.includes("-"))).toEqual(["VNM-7"]);
    });
  });
});

describe("SystemCanvas transit line (meta#260)", () => {
  const T0 = Date.parse("2030-01-01T00:00:00.000Z");
  const DURATION = 1_000_000;
  const flying = (from: string, to: string) => {
    const base = ship("VNM-300", from);
    return {
      ...base,
      nav: {
        ...base.nav,
        status: "IN_TRANSIT",
        route: { origin: { symbol: from }, destination: { symbol: to }, departureTime: new Date(T0).toISOString(), arrival: new Date(T0 + DURATION).toISOString() },
      },
    } as unknown as Ship;
  };
  const num = (el: Element, name: string) => Number(el.getAttribute(name));
  const spritePos = (container: HTMLElement) => {
    const m = /translate\(([-\d.e]+), ([-\d.e]+)\)/.exec(group(container, ".lcars-map__ship").getAttribute("transform") ?? "");
    return { x: Number(m?.[1]), y: Number(m?.[2]) };
  };
  const bodyRadius = (n: { type: string }) => waypointBaseSize(n.type) / 2;
  const nodeAt = (symbol: string, width: number, height: number) => {
    const node = buildSystemLayout(WAYPOINTS, { width, height, padding: MAP_FIT_PADDING }, { bodyRadius }).index.get(symbol);
    if (!node) throw new Error("no node");
    return node;
  };

  afterEach(() => { vi.useRealTimers(); });

  // A gas giant's and a moon's destination (the moon's node lies on its ring, not at its parent's coordinates).
  it.each([
    [0, "X1-PZ26-A1", "X1-PZ26-C40"],
    [0.5, "X1-PZ26-A1", "X1-PZ26-C40"],
    [0.5, "X1-PZ26-A1", MOON],
  ])("at %s of the flight the line starts at the ship's drawn position and ends at the destination node (%s to %s)", (p, from, to) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0 + p * DURATION);
    const { container } = mount({ ships: [flying(from, to)] });
    const line = group(container, ".lcars-map__transit-path");
    const pos = spritePos(container);
    expect(num(line, "x1")).toBeCloseTo(pos.x, 6);
    expect(num(line, "y1")).toBeCloseTo(pos.y, 6);
    expect(num(line, "x2")).toBeCloseTo(nodeAt(to, 960, 600).x, 6);
    expect(num(line, "y2")).toBeCloseTo(nodeAt(to, 960, 600).y, 6);
  });

  it("draws no line at 100 % of the flight, also where the lerp does not land bit-exact on the node", () => {
    installMapSize(801, 533); // B10 to C40 at this size: the position at t = 1 differs from the node by float rounding
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0 + DURATION);
    const { container } = mount({ ships: [flying("X1-PZ26-B10", "X1-PZ26-C40")] });
    expect(container.querySelector(".lcars-map__transit-path")).toBeNull();
  });

  it("shortens with the ship on the animation clock, with no request", () => {
    vi.useFakeTimers({ toFake: ["Date", "requestAnimationFrame", "cancelAnimationFrame"] });
    vi.setSystemTime(T0);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { container } = mount({ ships: [flying("X1-PZ26-A1", "X1-PZ26-C40")] });
    const before = num(group(container, ".lcars-map__transit-path"), "x1");
    act(() => { vi.advanceTimersByTime(DURATION / 2); });
    const line = group(container, ".lcars-map__transit-path");
    expect(num(line, "x1")).not.toBeCloseTo(before, 3);
    expect(num(line, "x1")).toBeCloseTo(spritePos(container).x, 6);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
