import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { Ship } from "../../../api/agentService";
import { NEAR_SCALE, type Arranged } from "../../../map/shipCrowds";
import { bigShipSpriteId, shipSpriteId } from "../../../map/sprites/ships";
import { ShipHulls, ShipLayer } from "./ShipLayer";

afterEach(cleanup);

const ship = (symbol: string, frame = "FRAME_PROBE") =>
  ({
    symbol,
    registration: { role: "SATELLITE" },
    nav: { status: "DOCKED" },
    frame: { symbol: frame },
    mounts: [{ symbol: "MOUNT_SURVEYOR_I" }],
    modules: null,
  }) as unknown as Ship;

const placed = (side: -1 | 1 = 1, compact = false): Arranged<Ship> => ({
  ship: ship("VNM-1"),
  pos: { x: 100, y: 100, angle: 0, side },
  label: "full",
  compact,
});

const draw = (a: Arranged<Ship>, scale = 1, selected: string | null = null) =>
  render(
    <svg>
      <ShipLayer ships={[a]} scale={scale} selectedSymbol={selected} />
    </svg>,
  ).container;

const num = (el: Element | null, name: string) => Number(el?.getAttribute(name));

describe("ShipLayer", () => {
  it.each([1, -1] as const)("puts a lone ship's chip beside its sprite (side %i), never over it", (side) => {
    for (const scale of [1, 3]) {
      const c = draw(placed(side), scale);
      const use = c.querySelector("use");
      const chip = c.querySelector(".lcars-map__ship-chip rect");
      const half = num(use, "width") / 2;
      if (side === 1) expect(num(chip, "x")).toBeGreaterThan(half);
      else expect(num(chip, "x") + num(chip, "width")).toBeLessThan(-half);
      cleanup();
    }
  });

  it("puts the chip under the ship where beside it would leave the canvas", () => {
    const c = render(
      <svg>
        <ShipLayer ships={[placed(-1)]} scale={1} selectedSymbol={null} span={{ left: 60, right: 500 }} />
      </svg>,
    ).container;
    const use = c.querySelector("use");
    const chip = c.querySelector(".lcars-map__ship-chip rect");
    expect(num(chip, "x")).toBe(-num(chip, "width") / 2);
    expect(num(chip, "y")).toBeGreaterThan(num(use, "height") / 2);
  });

  it("keeps a ring ship small with its chip above it", () => {
    const c = draw(placed(1, true), NEAR_SCALE);
    const use = c.querySelector("use");
    const chip = c.querySelector(".lcars-map__ship-chip rect");
    expect(num(use, "width") * NEAR_SCALE).toBeCloseTo(12);
    expect(num(chip, "y") + num(chip, "height")).toBeLessThan(num(use, "y"));
  });

  it("draws the ship's own livery and no nav-status tint", () => {
    const c = draw(placed());
    expect(c.querySelector("use")?.getAttribute("href")).toBe(`#${shipSpriteId("FRAME_PROBE", "VNM-1")}`);
    expect(c.querySelector(".lcars-map__ship")?.getAttribute("style")).toBeNull();
  });

  it.each([
    ["picked", 1, "VNM-1", false],
    ["zoomed in on", NEAR_SCALE, null, false],
    ["picked on a ring", NEAR_SCALE, "VNM-1", true],
  ] as const)("draws the big top view of a ship %s, with its fit, out of the pointer's way", (_, scale, selected, compact) => {
    const c = draw(placed(1, compact), scale, selected);
    const use = c.querySelector("use");
    expect(use?.getAttribute("href")).toBe(`#${bigShipSpriteId("FRAME_PROBE", "VNM-1", ship("VNM-1"))}`);
    expect(use?.getAttribute("style")).toContain("pointer-events: none");
  });

  it("keeps the picked ship's big view on a ring at one size, whatever the zoom", () => {
    const widths = [NEAR_SCALE, 32].map((scale) => {
      const width = num(draw(placed(1, true), scale, "VNM-1").querySelector("use"), "width") * scale;
      cleanup();
      return width;
    });
    expect(widths[0]).toBeCloseTo(widths[1] ?? 0);
  });
});

describe("ShipHulls", () => {
  it("presses a big ship where it is drawn, and only a big one", () => {
    const pressed: string[] = [];
    const onSelect = (symbol: string) => pressed.push(symbol);
    const small = render(
      <svg>
        <ShipHulls ships={[placed()]} scale={1} selectedSymbol={null} onSelect={onSelect} />
      </svg>,
    );
    expect(small.container.querySelector("[data-ship-hull]")).toBeNull();
    cleanup();
    const a = placed();
    const { container } = render(
      <svg>
        <ShipHulls ships={[a]} scale={1} selectedSymbol={a.ship.symbol} onSelect={onSelect} />
      </svg>,
    );
    const hull = container.querySelector(`[data-ship-hull="${a.ship.symbol}"]`);
    if (!hull) throw new Error("no hull");
    fireEvent.click(hull);
    expect(pressed).toEqual([a.ship.symbol]);
  });
});
