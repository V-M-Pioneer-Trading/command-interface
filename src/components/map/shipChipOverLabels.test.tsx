import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { SystemCanvas } from "./SystemCanvas";

// No label of a place covers a ship's chip (seen on the live X1-BQ73: the jump gate's construction words lay over the
// name of the ship parked at the gate). SVG paints in document order, so the ships come after the labels.

const waypoint = (symbol: string, type: string, x: number, y: number) =>
  ({ symbol, type, x, y, traits: [], isUnderConstruction: type === "JUMP_GATE" }) as unknown as Waypoint;
// X1-BQ73's gate and its planet A1, at their real coordinates, with its farthest asteroid for the fit.
const GATE = "X1-BQ73-I61";
const WAYPOINTS = [waypoint(GATE, "JUMP_GATE", 222, 291), waypoint("X1-BQ73-A1", "PLANET", -23, 4), waypoint("X1-BQ73-B8", "ASTEROID", -130, 357)];
const SHIP = {
  symbol: "RADOMSKY-2",
  registration: { role: "SATELLITE" },
  nav: {
    systemSymbol: "X1-BQ73",
    waypointSymbol: GATE,
    status: "IN_ORBIT",
    flightMode: "CRUISE",
    route: { origin: { symbol: GATE }, destination: { symbol: GATE }, departureTime: "2099-01-01T00:00:00.000Z", arrival: "2099-01-01T01:00:00.000Z" },
  },
  frame: { symbol: "FRAME_PROBE", name: "Probe" },
  fuel: { current: 0, capacity: 0 },
  cargo: { units: 0, capacity: 0 },
} as unknown as Ship;
const MARKS = new Map([[GATE, "Under construction · 16 %"]]);

const num = (el: Element, name: string) => Number(el.getAttribute(name));
const translate = (el: Element) => {
  const [, x, y] = /translate\(([^,]+),\s*([^)]+)\)/.exec(el.getAttribute("transform") ?? "") ?? [];
  return { x: Number(x), y: Number(y) };
};

const one = (container: HTMLElement, selector: string): Element => {
  const found = container.querySelector(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};

/** The lines of the gate's labels as boxes, in the chip's px (scale 1): half an em a letter, the condensed face's least. */
function labelBoxes(container: HTMLElement) {
  return [...container.querySelectorAll(".lcars-map__labels text")].flatMap((text) => {
    const font = num(one(container, ".lcars-map__labels"), "font-size");
    const spans = [...text.querySelectorAll("tspan")];
    let baseline = num(text, "y");
    return (spans.length === 0 ? [text] : spans).map((line) => {
      baseline += num(line, "dy");
      const half = ((line.textContent.length) * font * 0.5) / 2;
      const x = num(line, "x");
      return { left: x - half, right: x + half, top: baseline - font * 0.8, bottom: baseline + font * 0.2 };
    });
  });
}

afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("a ship's chip and a place's label", () => {
  it.each([
    ["wide", 844, 616, null, true],
    ["wide, picked", 844, 616, SHIP.symbol, true],
    ["phone", 226, 204, null, true],
    // The picked ship's big view pushes its chip below the words here.
    ["phone, picked", 226, 204, SHIP.symbol, false],
  ])("%s: the chip is drawn over the label it meets", (_name, width, height, picked, meets) => {
    installMapSize(width, height);
    const { container } = render(
      <SystemCanvas waypoints={WAYPOINTS} ships={[SHIP]} construction={MARKS} marks={{ ship: picked, waypoint: null, destination: null }} onPick={() => undefined} />,
    );
    const rect = one(container, ".lcars-map__ship-chip rect");
    const at = translate(one(container, ".lcars-map__ship"));
    const chip = { left: at.x + num(rect, "x"), top: at.y + num(rect, "y"), right: at.x + num(rect, "x") + num(rect, "width"), bottom: at.y + num(rect, "y") + num(rect, "height") };
    const met = labelBoxes(container).filter((l) => l.left < chip.right && l.right > chip.left && l.top < chip.bottom && l.bottom > chip.top);
    // The cases are real: where no label met the chip, the order would prove nothing.
    expect(met.length > 0).toBe(meets);

    const labels = one(container, ".lcars-map__labels");
    expect(labels.compareDocumentPosition(rect) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
});
