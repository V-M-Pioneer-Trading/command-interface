import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { X1_BQ73 } from "../../map/x1Bq73.fixture";
import { inBrowser } from "../../testing/inBrowser";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { SystemCanvas } from "./SystemCanvas";

// No label of a place covers a ship's name (seen on the live X1-BQ73: the jump gate's construction words lay over the
// name of the ship parked there), the name covers no words either, and a crowd's block keeps its count and its press.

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
  /** `<words> under <chip>` for every label line a chip's painted copy lies over. */
  covered: string[];
  /** The labels whose words were looked at. */
  words: string[];
  /** Each ship whose chip is not whole: what is over its middle or ends is another ship or a block. */
  broken: string[];
  /** What a press at the middle and ends of each crowd block lands on. */
  blocks: string[];
}

const MEASURE = `
document.querySelectorAll("body > div").forEach((box, i) => {
  box.scrollIntoView();
  const rects = (selector) => [...box.querySelectorAll(selector)];
  const meets = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const lines = rects(".lcars-map__labels text").flatMap((t) => (t.children.length ? [...t.children] : [t]));
  const chips = rects(".lcars-map__ship-chip");
  const covered = [];
  for (const line of lines) {
    const range = document.createRange();
    range.selectNodeContents(line);
    const words = range.getBoundingClientRect();
    for (const chip of chips) if (meets(words, chip.querySelector("rect").getBoundingClientRect())) covered.push(line.textContent + " under " + chip.textContent);
  }
  const at = (r) => [0.08, 0.5, 0.92].map((f) => document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2));
  const broken = chips.filter((chip) => at(chip.querySelector("rect").getBoundingClientRect())
    .some((hit) => hit?.closest(".lcars-map__ship") !== chip.closest(".lcars-map__ship"))).map((c) => c.textContent);
  const blocks = rects(".lcars-map__crowd-block rect").flatMap((r) => at(r.getBoundingClientRect()).map((hit) => hit?.closest(".lcars-map__crowd") ? "crowd" : hit?.closest(".lcars-map__ship")?.getAttribute("aria-label") ?? "other"));
  out[i] = { covered, words: lines.map((l) => l.textContent), broken, blocks };
});`;

const measure = (maps: string[]) => Object.values(inBrowser(maps.join(""), MEASURE) as Record<string, Measured>);

afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("a ship's chip and the places' words, in a real browser", () => {
  it("at the fit every word reads and every chip is whole, unpicked", { timeout: 90_000 }, () => {
    for (const found of measure(SIZES.map(([w, h]) => draw(FLEET, w, h)))) {
      expect(found.words).toEqual(expect.arrayContaining(["I61", "Under construction", "16 %", "F52"]));
      expect.soft(found.covered).toEqual([]);
      expect.soft(found.broken).toEqual([]);
    }
  });

  it("a crowd's block takes its own press, with a ship at its moon", { timeout: 90_000 }, () => {
    for (const found of measure(SIZES.map(([w, h]) => draw([...FLEET, ...CROWD], w, h)))) {
      expect(found.blocks.length).toBeGreaterThan(0);
      expect.soft(found.blocks).toEqual(found.blocks.map(() => "crowd"));
    }
  });

  it("the words take a chip's copy over them, picked and unpicked, wide and phone, and the copy takes no press", () => {
    for (const [width, height] of [...SIZES, [226, 204] as const]) {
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
