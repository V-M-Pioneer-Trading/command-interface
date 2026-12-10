import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import { ShipPopover } from "./ShipPopover";

const ship = (symbol: string) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    nav: { status: "DOCKED", waypointSymbol: "X1-A-A1", flightMode: "CRUISE", route: { destination: { symbol: "X1-A-A1" } } },
    fuel: { current: 1, capacity: 2 },
    cargo: { units: 1, capacity: 2 },
  }) as unknown as Ship;

afterEach(cleanup);

describe("ShipPopover", () => {
  it("offers one Open ship link, with the symbol encoded", () => {
    render(<ShipPopover ship={ship("A/B #1")} onClose={() => undefined} />);
    const links = screen.getAllByRole("link", { name: "Open ship" });
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("href")).toBe("#/ship/A%2FB%20%231");
  });
});
