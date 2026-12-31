import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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
