import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Ship } from "../../api/agentService";
import type { ShipActions } from "../../hooks/useShipActions";
import { partSpriteId } from "../../map/sprites/parts";
import { SystemsTab } from "./SystemsTab";

const part = (symbol: string, name: string) => ({ symbol, name, description: `About ${name}`, requirements: { slots: 1 } });

const SHIP = {
  symbol: "VNM-1",
  nav: { status: "DOCKED" },
  cargo: { inventory: [] },
  frame: { symbol: "FRAME_FRIGATE", moduleSlots: 4, mountingPoints: 3 },
  reactor: part("REACTOR_FISSION_I", "Fission Reactor I"),
  engine: part("ENGINE_ION_DRIVE_II", "Ion Drive II"),
  modules: [part("MODULE_CARGO_HOLD_III", "Cargo Hold III"), part("MODULE_FROM_THE_FUTURE_I", "Odd Box")],
  mounts: [part("MOUNT_SENSOR_ARRAY_I", "Sensor Array I")],
} as unknown as Ship;

const mount = () =>
  render(
    <SystemsTab ship={SHIP} ships={[SHIP]} actions={{ blocked: () => null } as unknown as ShipActions} credits={0} shipyard="no" yard={undefined} />,
  );

const glyphsIn = (el: HTMLElement) => [...el.querySelectorAll("svg[data-sprite]")].map((s) => s.getAttribute("data-sprite"));
/** A screen reader hears the name once: from the text or the label beside the glyph, never from the glyph too. */
const silent = (el: HTMLElement) => [...el.querySelectorAll("svg")].every((s) => s.getAttribute("aria-hidden") === "true");

describe("Parts tool glyphs", () => {
  afterEach(cleanup);

  it("draws each filled slot, mounting point, reactor and engine of the blueprint, and nothing in a free one", () => {
    mount();
    const slots = within(screen.getByRole("list", { name: "Module slots" })).getAllByRole("button");
    expect(slots.map(glyphsIn)).toEqual([[partSpriteId("MODULE_CARGO_HOLD_III")], [], [], []]);
    expect(slots.map((s) => s.textContent)).toEqual(["Cargo Hold III", "Odd Box", "Free", "Free"]);

    const points = within(screen.getByRole("list", { name: "Mounting points" })).getAllByRole("button");
    expect(points.map(glyphsIn)).toEqual([[partSpriteId("MOUNT_SENSOR_ARRAY_I")], [], []]);
    expect(points[0]?.getAttribute("aria-label")).toBe("Mount 1 · Sensor Array I");

    const reactor = screen.getByRole("button", { name: "Reactor · Fission Reactor I" });
    const engine = screen.getByRole("button", { name: "Engine · Ion Drive II" });
    expect(glyphsIn(reactor)).toEqual([partSpriteId("REACTOR_FISSION_I")]);
    expect(glyphsIn(engine)).toEqual([partSpriteId("ENGINE_ION_DRIVE_II")]);
    expect([...slots, ...points, reactor, engine].every(silent)).toBe(true);
  });

  it("puts the glyph in front of each row of Mounts and Modules", () => {
    mount();
    const mounts = within(screen.getByRole("list", { name: "Installed mounts" })).getAllByRole("button");
    const modules = within(screen.getByRole("list", { name: "Installed modules" })).getAllByRole("button");
    expect(mounts.map(glyphsIn)).toEqual([[partSpriteId("MOUNT_SENSOR_ARRAY_I")]]);
    expect(modules.map(glyphsIn)).toEqual([[partSpriteId("MODULE_CARGO_HOLD_III")], []]);
    expect(modules[0]?.firstElementChild?.tagName).toBe("svg");
    expect([...mounts, ...modules].every(silent)).toBe(true);
  });

  it("draws the picked part large on its card, and none for an unknown or free one", () => {
    const { container } = mount();
    const card = () => container.querySelector<HTMLElement>(".lcars-blueprint__detail") ?? container;
    fireEvent.click(screen.getByRole("button", { name: "Engine · Ion Drive II" }));
    expect(glyphsIn(card())).toEqual([partSpriteId("ENGINE_ION_DRIVE_II")]);
    expect(card().querySelector("svg")?.getAttribute("width")).toBe("54");
    expect(silent(card())).toBe(true);

    const modules = within(screen.getByRole("list", { name: "Installed modules" }));
    fireEvent.click(modules.getByRole("button", { name: /Odd Box/ }));
    expect(card().querySelector("svg")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mount 2 · free" }));
    expect(glyphsIn(card())).toEqual([]);
  });
});
