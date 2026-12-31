import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { GoodName } from "./GoodName";

afterEach(cleanup);

const drawn = (symbol: string, size: 24 | 48 = 24) => {
  const { container } = render(<button type="button"><GoodName symbol={symbol} size={size} /></button>);
  const svg = container.querySelector("svg");
  return svg && { id: svg.getAttribute("data-sprite"), width: svg.getAttribute("width"), hidden: svg.getAttribute("aria-hidden") };
};

describe("GoodName", () => {
  it.each([24, 48] as const)("puts a silent sprite of %i px before the name, which is read once", (size) => {
    expect(drawn("IRON_ORE", size)).toEqual({ id: "good-IRON_ORE", width: String(size), hidden: "true" });
    expect(screen.getByRole("button", { name: "IRON_ORE" }).textContent).toBe("IRON_ORE");
  });

  it.each([
    ["MODULE_CARGO_HOLD_II", "part-m_cargo-2"],
    ["MOUNT_MINING_LASER_I", "part-t_mining-1"],
    ["ENGINE_ION_DRIVE_I", "part-e_ion-1"],
    ["REACTOR_SOLAR_I", "part-r_solar-1"],
    ["FRAME_FRIGATE", "ship-FRIGATE-neutral"],
    ["SHIP_PROBE", "ship-PROBE-neutral"],
  ])("draws %s from the ship and part art", (symbol, id) => {
    expect(drawn(symbol)).toEqual({ id, width: "24", hidden: "true" });
  });

  it("draws SHIP_PARTS as the trade good it is", () => {
    expect(drawn("SHIP_PARTS")?.id).toBe("good-SHIP_PARTS");
  });

  it.each(["UNOBTAINIUM", "MODULE_UNHEARD_OF", "FRAME_UNHEARD_OF", "SHIP_UNHEARD_OF"])("keeps %s as text, with no picture", (symbol) => {
    expect(drawn(symbol)).toBeNull();
    expect(screen.getByRole("button", { name: symbol })).toBeTruthy();
  });

  it("says the caller's words in place of the symbol", () => {
    render(<GoodName symbol="IRON_ORE" size={24}>Iron ore</GoodName>);
    expect(screen.getByText("Iron ore")).toBeTruthy();
  });
});
