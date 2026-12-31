import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentService, type RoutesEarnings } from "../../api/agentService";
import { automationService, type ShipTask } from "../../api/automationService";
import { ApiError } from "../../api/client";
import { queryKeys } from "../../hooks/queryKeys";
import { hourEnd, routeEarnings, routeRow } from "../../testing/earnings";
import { RoutesSection } from "./RoutesSection";
import { goodSprites } from "../../testing/sprites";

const n = (v: number) => v.toLocaleString();
const MINING = routeRow({ kind: "mining", from: "X1-A-B1", to: "X1-A-H1", sold: ["IRON_ORE"], cycles: 3, averageSeconds: 2_040 }, 1_200);
const LOSS = routeRow({ kind: "scout", from: "X1-A" }, -300);
const HAND = routeRow({ row: "by-hand" }, 900);

let read: MockInstance<typeof agentService.getRouteEarnings>;
let tasks: MockInstance<typeof automationService.getShipTasks>;
let client: QueryClient;

beforeEach(() => {
  vi.useFakeTimers();
  read = vi.spyOn(agentService, "getRouteEarnings").mockResolvedValue(routeEarnings([HAND, LOSS, MINING]));
  tasks = vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const settle = () => act(() => vi.advanceTimersByTimeAsync(100));
async function open(data?: RoutesEarnings) {
  if (data) read.mockResolvedValue(data);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><RoutesSection /></QueryClientProvider>);
  await settle();
  return view;
}
const text = () => document.body.textContent;
const list = () => screen.getByRole("list", { name: "Routes" });
const rows = () => within(list()).getAllByRole("button");
const row = (i: number): HTMLElement => {
  const found = rows()[i];
  if (!found) throw new Error(`no row ${String(i)}`);
  return found;
};
const card = () => screen.getByRole("region", { name: "Route" });
const strip = () => screen.getByTestId("routes-strip");
const line = (label: string) => within(card()).getByText(label).nextElementSibling?.textContent;

describe("RoutesSection", () => {
  it("says how many routes and the fleet's net per hour, from the read's own total", async () => {
    await open();
    expect(strip().textContent).toContain(`2 routes · net ${n(1800)} cr/h`);
    expect(read).toHaveBeenCalledWith("6h");
  });

  it("words a route's row in plain text, and puts each good's sprite on its card", async () => {
    await open(routeEarnings([routeRow({ kind: "mining", from: "X1-A-B1", to: "X1-A-H1", sold: ["IRON_ORE", "COPPER_ORE", "ALUMINUM_ORE"] }, 100)]));
    expect(within(list()).getByRole("button", { name: /Iron ore, copper ore, aluminum ore/ })).toBeTruthy();
    expect(goodSprites(list())).toEqual([]);
    expect(card().textContent).toContain("Mining · Iron ore, copper ore, aluminum ore");
    expect(goodSprites(card())).toEqual(["good-IRON_ORE 24", "good-COPPER_ORE 24", "good-ALUMINUM_ORE 24"]);
  });

  it("lists best first with By hand last, a loss marked", async () => {
    await open();
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining("X1-A-B1 → X1-A-H1"),
      expect.stringContaining("Markets of X1-A"),
      expect.stringContaining("Not a route"),
    ]);
    expect(within(row(1)).getByText("-300").className).toContain("loss");
  });

  it("shows the first row in the card, with what came in, its cycles and the ships of the task read", async () => {
    tasks.mockResolvedValue([
      { shipSymbol: "S-2", taskKind: "mining", asteroidWaypoint: "X1-A-B1", marketWaypoint: "X1-A-H1", contractId: null, manual: false } as ShipTask,
      { shipSymbol: "S-3", taskKind: "mining", asteroidWaypoint: "X1-A-B1", marketWaypoint: null, contractId: null, manual: false } as ShipTask,
    ]);
    await open();
    expect(line("Came in")).toBe(`${n(1200)} cr/h`);
    expect(line("Went out (goods, fuel)")).toBe("0 cr/h");
    expect(line("Per ship")).toBe("600 cr/h");
    expect(line("Cycles finished")).toBe("3");
    expect(line("A cycle takes")).toBe("34 min");
    const links = within(card()).getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["S-2 ›", "#/ship/S-2"],
      ["S-3 · market not chosen yet ›", "#/ship/S-3"],
      ["Show on map ›", "#/system/X1-A"],
    ]);
    expect(within(card()).getByRole("img", { name: /Credits per hour/ })).toBeTruthy();
  });

  it("opens the card of the picked row: a loss says why; By hand has no ships, cycles or map", async () => {
    await open();
    fireEvent.click(row(1));
    expect(card().textContent).toContain("Scouting earns nothing by itself");
    fireEvent.click(row(2));
    expect(card().textContent).toContain("contracts you accepted or fulfilled yourself");
    expect(within(card()).queryByRole("link")).toBeNull();
    expect(within(card()).queryByText("Cycles finished")).toBeNull();
  });

  it("keeps the pick when the window is switched, a window not read before included", async () => {
    await open();
    fireEvent.click(row(1));
    for (const name of ["Last hour", "6 h"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      await settle();
      expect(rows().map((r) => r.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
      expect(card().textContent).toContain("Markets of X1-A");
    }
  });

  it("words By hand with the contract payments made by hand", async () => {
    await open(routeEarnings([HAND]));
    expect(row(0).textContent).toContain("your own trades and contract payments");
    expect(card().textContent).toContain("contracts you accepted or fulfilled yourself");
  });

  it("never writes -0, and rounds halves away from zero as the service does", async () => {
    const small = routeRow({ row: "by-hand" }, -2);
    await open(routeEarnings([small], { countsSince: hourEnd(30), start: hourEnd(6) }));
    expect(line("Went out (goods, fuel)")).toBe("0 cr/h");
    cleanup();
    await open(routeEarnings([routeRow({ row: "by-hand" }, -5)], { countsSince: hourEnd(30), start: hourEnd(2) }));
    expect(line("Went out (goods, fuel)")).toBe("-3 cr/h");
  });

  it("asks for the picked window only", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Last hour" }));
    await settle();
    expect(read).toHaveBeenLastCalledWith("1h");
    read.mockClear();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(read.mock.calls.length).toBeGreaterThan(0);
    expect(read.mock.calls.every(([w]) => w === "1h")).toBe(true);
  });

  it("asks nothing once the view is left", async () => {
    const view = await open();
    view.unmount();
    read.mockClear();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(read).not.toHaveBeenCalled();
  });

  it("says in words what the money is while there is no route", async () => {
    await open(routeEarnings([routeRow({ row: "by-hand" }, -4_992)]));
    expect(strip().textContent).toContain(`0 routes · net ${n(-4992)} cr/h`);
    expect(text()).toContain("No route in this window");
    expect(card().textContent).toContain("contracts you accepted or fulfilled yourself");
  });

  it.each([
    ["no ledger", routeEarnings([], { countsSince: null, start: null, covered: false, total: null }), "nothing counted yet", "—"],
    ["covered, nothing", routeEarnings([]), "No money moved in this window", "0 cr/h"],
    ["not covered, nothing", routeEarnings([], { covered: false, total: null }), "counting since", "—"],
  ])("%s", async (_name, data, words, net) => {
    await open(data);
    expect(text()).toContain(words);
    // Nothing read is no count of routes either; a covered empty window has none.
    expect(strip().textContent).toContain(data.total === null ? "— routes" : "0 routes");
    expect(strip().textContent).toContain(`net ${net}`);
    expect(screen.queryByRole("region", { name: "Route" })).toBeNull();
  });

  it("says since when it counts since the reset", async () => {
    await open();
    expect(text()).not.toContain("counting since");
    fireEvent.click(screen.getByRole("button", { name: "Since reset" }));
    await settle();
    expect(text()).toContain("counting since");
  });

  it("keeps the last answer through a 503", async () => {
    await open();
    read.mockRejectedValue(new ApiError(503, "busy"));
    await act(() => client.refetchQueries({ queryKey: queryKeys.routeEarnings("6h") }));
    await settle();
    expect(rows()).toHaveLength(3);
    expect(text()).toContain("Not refreshed");
  });

  it("drops the answer on any other failure", async () => {
    await open();
    read.mockRejectedValue(new ApiError(500, "broken"));
    await act(() => { void client.refetchQueries({ queryKey: queryKeys.routeEarnings("6h") }); return vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.queryByRole("list", { name: "Routes" })).toBeNull();
    expect(text()).toContain("broken");
  });
});
