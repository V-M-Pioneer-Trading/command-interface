import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import type { KnownSystem } from "../../api/navigationService";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { GalaxyCanvas } from "./GalaxyCanvas";
import { SystemCanvas } from "./SystemCanvas";

// meta#581: the galaxy level looks like the mock.

const system = (symbol: string, x: number, charted = true) =>
  ({ symbol, x, y: 0, type: "ORANGE_STAR", charted, connections: [] }) as unknown as KnownSystem;
const SYSTEMS = [system("X1-A", 0), system("X1-B", 400), system("X1-C", 800, false)];

beforeEach(() => { installMapSize(); });
afterEach(() => { cleanup(); uninstallMapSize(); });

const draw = (shown: string | null = "X1-B") =>
  render(
    <GalaxyCanvas systems={SYSTEMS} ships={[] as Ship[]} home="X1-A" shown={shown} kindOf={() => "none"} kindOrder={[]} onOpen={() => undefined} />,
  );
const node = (symbol: string) => {
  const found = document.querySelector(`[data-system="${symbol}"]`);
  if (!found) throw new Error(`no ${symbol}`);
  return found;
};

describe("GalaxyCanvas look", () => {
  it("has its own flat ground, and the system map has not", () => {
    draw();
    expect(document.querySelector(".lcars-system-map__canvas")?.classList.contains("lcars-galaxy__ground")).toBe(true);
    cleanup();
    render(<SystemCanvas waypoints={[]} ships={[]} marks={{ ship: null, waypoint: null, destination: null }} onPick={() => undefined} />);
    expect(document.querySelector(".lcars-galaxy__ground")).toBeNull();
  });

  it("draws 16 px points, the ring on the home system only", () => {
    draw();
    for (const s of ["X1-A", "X1-B", "X1-C"]) expect(node(s).querySelector(".lcars-galaxy__point")?.getAttribute("r")).toBe("8");
    expect(document.querySelectorAll(".lcars-galaxy__home")).toHaveLength(1);
    expect(node("X1-A").querySelector(".lcars-galaxy__home")).not.toBeNull();
  });

  it("writes the name under the point on a plate", () => {
    draw();
    for (const s of ["X1-A", "X1-B", "X1-C"]) {
      expect(Number(node(s).querySelector(".lcars-galaxy__plate")?.getAttribute("y"))).toBeGreaterThan(8);
      expect(Number(node(s).querySelector(".lcars-galaxy__name")?.getAttribute("y"))).toBeGreaterThan(8);
    }
    expect(node("X1-A").querySelector(".lcars-galaxy__name")?.textContent).toBe("X1-A · home");
  });

  it("marks only the system last shown", () => {
    draw();
    expect([...document.querySelectorAll(".lcars-galaxy__system.is-shown")].map((g) => g.getAttribute("data-system"))).toEqual(["X1-B"]);
  });

  it("says not charted on its own line under the name", () => {
    draw();
    expect(node("X1-C").querySelector(".lcars-galaxy__name")?.textContent).toBe("X1-C");
    const note = node("X1-C").querySelector(".lcars-galaxy__note");
    expect(note?.textContent).toBe("not charted");
    expect(Number(note?.getAttribute("y"))).toBeGreaterThan(Number(node("X1-C").querySelector(".lcars-galaxy__name")?.getAttribute("y")));
  });

  it("names the level between the zoom buttons", () => {
    draw();
    const group = screen.getByRole("group", { name: "Zoom" });
    expect([...group.children].map((c) => c.textContent)).toEqual(["−", "Galaxy", "+", "⌂"]);
  });
});

// Fix round 1 (the validator's two cases): where ships are, and the home system's name, show without hover.
const place = (symbol: string, x: number, y: number) =>
  ({ symbol, x, y, type: "ORANGE_STAR", charted: true, connections: [] }) as unknown as KnownSystem;
const shipsAt = (system: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ symbol: `${system}-S${String(i + 1)}`, nav: { systemSymbol: system } })) as unknown as Ship[];

const show = (systems: KnownSystem[], ships: Ship[], home: string) =>
  render(<GalaxyCanvas systems={systems} ships={ships} home={home} kindOf={() => "none"} kindOrder={["none"]} onOpen={() => undefined} />);

/** The number of ships a system shows without hover: its drawn blocks or names, else the total beside its point. */
function shipsShown(symbol: string): number {
  const total = document.querySelector(`[data-total="${symbol}"]`);
  if (total) {
    expect(total.closest(".is-crowded")).toBeNull();
    return Number(total.textContent);
  }
  const drawn = [...node(symbol).querySelectorAll(".lcars-galaxy__ships > g")].filter((g) => !g.closest(".is-crowded"));
  return drawn.reduce((sum, g) => sum + (g.classList.contains("lcars-map__crowd-block") ? Number(g.textContent) : 1), 0);
}

const homeName = () => {
  const found = [...document.querySelectorAll(".lcars-galaxy__name")].filter((t) => t.textContent.endsWith("· home") && !t.closest(".is-crowded"));
  return found.map((t) => t.textContent);
};

describe("GalaxyCanvas in close quarters", () => {
  it("keeps the home name and its ships on a wide map with close gate neighbours", () => {
    installMapSize(844, 728);
    show(
      [place("X1-BQ73", 18455, 1992), place("X1-AA1", 18475, 2150), place("X1-BB2", 18440, 1860), place("X1-CC3", 20900, 2900)],
      shipsAt("X1-BQ73", 2),
      "X1-BQ73",
    );
    expect(homeName()).toEqual(["X1-BQ73 · home"]);
    expect(shipsShown("X1-BQ73")).toBe(2);
  });

  it("shows every system's ships on a phone, at the fit and at full zoom", () => {
    installMapSize(226, 454);
    show(
      [place("X1-BQ73", 0, 10), place("X1-FH26", -270, -120), place("X1-SV21", 250, -150), place("X1-K68", 300, 150), place("X1-TN58", -210, 200)],
      [...shipsAt("X1-BQ73", 41), ...shipsAt("X1-FH26", 13), ...shipsAt("X1-SV21", 2)],
      "X1-BQ73",
    );
    const counts = () => ["X1-BQ73", "X1-FH26", "X1-SV21"].map(shipsShown);
    expect(homeName()).toEqual(["X1-BQ73 · home"]);
    expect(counts()).toEqual([41, 13, 2]);
    const zoomIn = screen.getByRole("button", { name: "Zoom in" });
    while (!zoomIn.hasAttribute("disabled")) fireEvent.click(zoomIn);
    expect(counts()).toEqual([41, 13, 2]);
  });
});

// Fix round 2: a point always wins, and the badge sits on its own point.
describe("GalaxyCanvas points and badges", () => {
  const SYSTEMS_CLOSE = [place("X1-BQ73", 18455, 1992), place("X1-AA1", 18475, 2150), place("X1-BB2", 18440, 1860), place("X1-CC3", 20900, 2900)];

  it("paints every point over the names, and a click on each opens its system", () => {
    installMapSize(844, 728);
    const onOpen = vi.fn();
    render(<GalaxyCanvas systems={SYSTEMS_CLOSE} ships={shipsAt("X1-BQ73", 2)} home="X1-BQ73" kindOf={() => "none"} kindOrder={["none"]} onOpen={onOpen} />);
    for (const s of SYSTEMS_CLOSE) {
      const over = document.querySelector(`[data-point="${s.symbol}"]`);
      const point = over?.querySelector(".lcars-galaxy__point");
      if (!over || !point) throw new Error(`no point over ${s.symbol}`);
      expect(over.getAttribute("transform")).toBe(node(s.symbol).getAttribute("transform"));
      for (const name of document.querySelectorAll(".lcars-galaxy__name")) expect(name.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.click(point);
      expect(onOpen).toHaveBeenLastCalledWith(s.symbol);
    }
  });

  it("puts a system's number on its own point's upper right corner", () => {
    installMapSize(844, 728);
    const systems = [place("X1-H", 0, 0), place("X1-N10", -174, 65), place("X1-N11", -865, -1441), place("X1-N12", 383, 924), place("X1-N13", 88, -684), place("X1-N14", -222, 116), place("X1-N15", -4, -1655)];
    show(systems, [...shipsAt("X1-H", 2), ...shipsAt("X1-N10", 3), ...shipsAt("X1-N11", 8)], "X1-H");
    const badge = document.querySelector('[data-total="X1-N10"]');
    expect(badge?.textContent).toBe("3");
    expect(badge?.getAttribute("transform")).toBe(node("X1-N10").getAttribute("transform"));
    const rect = badge?.querySelector("rect");
    const centreX = Number(rect?.getAttribute("x")) + Number(rect?.getAttribute("width")) / 2;
    const centreY = Number(rect?.getAttribute("y")) + Number(rect?.getAttribute("height")) / 2;
    expect([centreX, centreY]).toEqual([7, -7]);
  });
});
