import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { X1_BQ73 } from "../../map/x1Bq73.fixture";
import { inBrowser } from "../../testing/inBrowser";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { SystemCanvas } from "./SystemCanvas";

// A ship's name chip touches its own ship, lies wholly on the canvas and is painted over the places' words (seen on the
// live X1-BQ73: the jump gate's construction words lay over the name of the ship parked there), and a crowd's block
// keeps its count and its press.

const WAYPOINTS = X1_BQ73.map((w) => ({ ...w, traits: [] })) as unknown as Waypoint[];
const GATE = "X1-BQ73-I61";
const ship = (symbol: string, frame: string, at: string) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: "X1-BQ73",
      waypointSymbol: at,
      status: "IN_ORBIT",
      flightMode: "CRUISE",
      route: { origin: { symbol: at }, destination: { symbol: at }, departureTime: "2099-01-01T00:00:00.000Z", arrival: "2099-01-01T01:00:00.000Z" },
    },
    frame: { symbol: frame },
    mounts: [],
    modules: [],
  }) as unknown as Ship;
// The live fleet.
const FLEET = [ship("RADOMSKY-1", "FRAME_FRIGATE", "X1-BQ73-E50"), ship("RADOMSKY-2", "FRAME_PROBE", GATE)];
// Four ships make a crowd of A1; one more is at its moon.
const CROWD = [
  ...[3, 4, 5, 6].map((n) => ship(`RADOMSKY-${String(n)}`, "FRAME_DRONE", "X1-BQ73-A1")),
  ship("RADOMSKY-9", "FRAME_DRONE", "X1-BQ73-A2"),
];
const MARKS = new Map([[GATE, "Under construction · 16 %"]]);
/** The map's canvas in a 1600x900 and a 1280x720 window. */
const SIZES = [[1004, 616], [684, 436]] as const;
const PHONE = [226, 204] as const;

function draw(ships: Ship[], width: number, height: number, picked: string | null = null): string {
  installMapSize(width, height);
  const { container } = render(
    <SystemCanvas waypoints={WAYPOINTS} ships={ships} construction={MARKS} marks={{ ship: picked, waypoint: null, destination: null }} onPick={() => undefined} />,
  );
  const map = container.querySelector(".lcars-system-map__svg")?.outerHTML ?? "";
  cleanup();
  uninstallMapSize();
  return `<div style="width: ${String(width)}px; height: ${String(height)}px">${map}</div>`;
}

interface Measured {
  /** Each ship's chip: px between it and its ship's drawing, and whether it lies wholly inside the canvas. */
  chips: { name: string; gap: number; inside: boolean }[];
  /** Each ship whose chip is not whole: what is over its middle or ends is another ship or a block. */
  broken: string[];
  /** What a press at the middle and ends of each crowd block lands on. */
  blocks: string[];
  /** What a press at the middle of the gate's point lands on. */
  gate: string;
  /** What a press lands on along RADOMSKY-2's chip, where no place's point lies under it. */
  free: string[];
}

const MEASURE = `
document.querySelectorAll("body > div").forEach((box, i) => {
  box.scrollIntoView();
  const rects = (selector) => [...box.querySelectorAll(selector)];
  const frame = box.querySelector("svg").getBoundingClientRect();
  const found = rects(".lcars-map__ship-chip").map((chip) => {
    const pill = chip.querySelector("rect").getBoundingClientRect();
    const hull = chip.closest(".lcars-map__ship").querySelector(":scope > g > use").getBoundingClientRect();
    return {
      name: chip.textContent,
      gap: Math.max(pill.left - hull.right, hull.left - pill.right, pill.top - hull.bottom, hull.top - pill.bottom),
      inside: pill.left >= frame.left - 0.5 && pill.right <= frame.right + 0.5 && pill.top >= frame.top - 0.5 && pill.bottom <= frame.bottom + 0.5,
    };
  });
  const chips = rects(".lcars-map__ship-chip");
  const at = (r) => [0.08, 0.5, 0.92].map((f) => document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2));
  const places = (hit) => hit?.hasAttribute("data-place");
  const broken = chips.filter((chip) => at(chip.querySelector("rect").getBoundingClientRect())
    .some((hit) => !places(hit) && hit?.closest(".lcars-map__ship") !== chip.closest(".lcars-map__ship"))).map((c) => c.textContent);
  const blocks = rects(".lcars-map__crowd-block rect").flatMap((r) => at(r.getBoundingClientRect()).map((hit) => hit?.closest(".lcars-map__crowd") ? "crowd" : hit?.closest(".lcars-map__ship")?.getAttribute("aria-label") ?? "other"));
  const owner = (hit) => hit?.getAttribute("data-place") ?? hit?.closest("[role=button]")?.getAttribute("aria-label").split(" · ")[0] ?? "none";
  const middle = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  const point = box.querySelector('[role=button][aria-label^="X1-BQ73-I61"] > use').getBoundingClientRect();
  const gate = owner(document.elementFromPoint(...middle(point)));
  const pill = chips.find((c) => c.textContent === "RADOMSKY-2").querySelector("rect").getBoundingClientRect();
  const free = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9].map((f) => document.elementFromPoint(pill.left + pill.width * f, pill.top + pill.height / 2))
    .filter((hit) => !hit?.hasAttribute("data-place")).map(owner);
  out[i] = { chips: found, broken, blocks, gate, free };
});`;

const measure = (maps: string[]) => Object.values(inBrowser(maps.join(""), MEASURE) as Record<string, Measured>);

afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("a ship's chip and the places' words, in a real browser", () => {
  it("at the fit each chip touches its ship, whole and inside the canvas, wide and phone", { timeout: 90_000 }, () => {
    for (const found of measure([...SIZES, PHONE].map(([w, h]) => draw(FLEET, w, h)))) {
      expect(found.chips.map((chip) => chip.name).sort()).toEqual(["RADOMSKY-1", "RADOMSKY-2"]);
      for (const chip of found.chips) {
        // The chip stays clear of the hull's square, which is wider than a slim hull's pixels.
        expect.soft(chip.gap, chip.name).toBeLessThanOrEqual(10);
        expect.soft(chip.inside, chip.name).toBe(true);
      }
      expect.soft(found.broken).toEqual([]);
    }
  });

  it("a press on the gate's point under a chip is the gate's, the rest of the chip its ship's", { timeout: 90_000 }, () => {
    for (const found of measure(SIZES.map(([w, h]) => draw(FLEET, w, h)))) {
      expect.soft(found.gate).toBe(GATE);
      expect.soft(found.free.length).toBeGreaterThan(0);
      expect.soft(found.free).toEqual(found.free.map(() => "RADOMSKY-2"));
    }
  });

  it("a click there picks the gate, and the point adds no button", () => {
    installMapSize(...SIZES[0]);
    const picks: unknown[] = [];
    const { container } = render(
      <SystemCanvas waypoints={WAYPOINTS} ships={FLEET} construction={MARKS} marks={{ ship: null, waypoint: null, destination: null }} onPick={(pick) => picks.push(pick)} />,
    );
    const point = container.querySelector(`[data-place="${GATE}"]`);
    if (!point) throw new Error("no point over the chips");
    fireEvent.click(point);
    expect(picks).toEqual([{ kind: "waypoint", symbol: GATE }]);
    expect(point.closest("[aria-hidden]")).not.toBeNull();
    expect(point.closest("[role], [tabindex]:not(.lcars-system-map__svg)")).toBeNull();
  });

  it("a crowd's block takes its own press, with a ship at its moon", { timeout: 90_000 }, () => {
    for (const found of measure(SIZES.map(([w, h]) => draw([...FLEET, ...CROWD], w, h)))) {
      expect(found.blocks.length).toBeGreaterThan(0);
      expect.soft(found.blocks).toEqual(found.blocks.map(() => "crowd"));
    }
  });

  it("the words take a chip's copy over them, picked and unpicked, wide and phone, and the copy takes no press", () => {
    for (const [width, height] of [...SIZES, PHONE]) {
      for (const picked of [null, "RADOMSKY-2"]) {
        installMapSize(width, height);
        const { container } = render(
          <SystemCanvas waypoints={WAYPOINTS} ships={FLEET} construction={MARKS} marks={{ ship: picked, waypoint: null, destination: null }} onPick={() => undefined} />,
        );
        const svg = container.querySelector(".lcars-system-map__svg");
        const order = [...(svg?.querySelectorAll(".lcars-map__ships, .lcars-map__crowds, .lcars-map__labels, .lcars-map__chips-over") ?? [])];
        expect(order.map((g) => g.getAttribute("class"))).toEqual(["lcars-map__ships", "lcars-map__crowds", "lcars-map__labels", "lcars-map__chips-over"]);
        expect([...container.querySelectorAll(".lcars-map__chip-copy")].map((c) => c.textContent).sort()).toEqual(["RADOMSKY-1", "RADOMSKY-2"]);
        expect(container.querySelector(".lcars-map__chips-over [role], .lcars-map__chips-over [tabindex]")).toBeNull();
        cleanup();
        uninstallMapSize();
      }
    }
  });
});
