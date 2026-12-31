import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { shipEarnings } from "../../testing/earnings";
import { agentService, type Ship } from "../../api/agentService";
import { automationService, type ShipTask } from "../../api/automationService";
import { fleetService } from "../../api/fleetService";
import { useKnobsQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { bigShipSpriteId } from "../../map/sprites/ships";
import { FleetSection } from "./FleetSection";

// meta#405: the card of the picked or ticked ships beside the table.

const operator: Operator = { isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("t"), can: () => true };
const ship = (symbol: string, system = "X1-A", status = "DOCKED") =>
  ({
    symbol,
    frame: { symbol: "FRAME_PROBE" },
    nav: { systemSymbol: system, waypointSymbol: `${system}-A1`, status, route: { destination: { symbol: `${system}-Z9` } } },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 10, capacity: 40 },
  }) as Ship;
const task = (extra: Partial<ShipTask> = {}) =>
  ({ taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-B1", contractId: null, manual: false, pinnedKind: null, unable: [], failureCount: 0, unrelatedFailureCount: 0, ...extra }) as ShipTask;

let tasks: Record<string, ShipTask | null>;
let fleet: Ship[];
let answer: () => void;
let held: boolean;
let client: QueryClient;

beforeEach(() => {
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  held = false;
  answer = () => undefined;
  fleet = [ship("S-1"), ship("S-2", "X1-B", "IN_TRANSIT"), ship("S-3", "X1-B")];
  // S-3 has no task row: once the task read answers it moves to the top of the list.
  tasks = { "S-1": task(), "S-2": task({ failureCount: 2, unrelatedFailureCount: 1, pinnedKind: "mining" }), "S-3": null };
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
  vi.spyOn(automationService, "getStatus").mockResolvedValue({ mode: "live", status: "armed" });
  vi.spyOn(automationService, "getShipTasks").mockImplementation(async () => {
    if (held) await new Promise<void>((resolve) => { answer = resolve; });
    return Object.entries(tasks).flatMap(([shipSymbol, t]) => (t ? [{ ...t, shipSymbol }] : []));
  });
  vi.spyOn(fleetService, "navigate");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function mount(knobs?: { name: string; value: number }[]) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  if (knobs) client.setQueryData(queryKeys.knobs(), knobs);
  render(
    <QueryClientProvider client={client}>
      <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
        <OperatorContext.Provider value={operator}>
          <FleetSection />
        </OperatorContext.Provider>
      </AlertContext.Provider>
    </QueryClientProvider>,
  );
  await screen.findByRole("table");
}
const card = () => within(screen.getByRole("region", { name: "Ship" }));
const picked = () => card().getByRole("heading").textContent;
const group = () => within(screen.getByRole("region", { name: "Fleet actions" }));
const nameButton = (symbol: string) => within(screen.getByRole("table")).getByRole("button", { name: symbol });
const rowOf = (symbol: string) => nameButton(symbol).closest("tr") as HTMLElement;
const tick = (symbol: string) => { fireEvent.click(screen.getByRole("checkbox", { name: `Select ${symbol}` })); };
const chooseSystem = (name: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: /^System/ }));
  fireEvent.click(within(screen.getByRole("group", { name: "System" })).getByRole("button", { name }));
};
const answered = () => screen.findByRole("button", { name: "Idle pool 1" });

describe("the picked ship", () => {
  it("is the first shown row, also once the task read answers and changes the order", async () => {
    held = true;
    await mount();
    expect(picked()).toBe("S-1");
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); answer(); });
    await answered();
    expect(picked()).toBe("S-3");
    expect(nameButton("S-3").getAttribute("aria-pressed")).toBe("true");
  });

  it("changes with a click on a row, sends nothing and survives a poll that reorders", async () => {
    await mount();
    await answered();
    const reads = vi.mocked(agentService.getShips).mock.calls.length + vi.mocked(automationService.getShipTasks).mock.calls.length;
    fireEvent.click(within(rowOf("S-1")).getByTitle("10/40"));
    expect(picked()).toBe("S-1");
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(vi.mocked(agentService.getShips).mock.calls.length + vi.mocked(automationService.getShipTasks).mock.calls.length).toBe(reads);
    tasks["S-1"] = null;
    tasks["S-3"] = task();
    await act(() => client.refetchQueries({ queryKey: queryKeys.shipTasks() }));
    expect(picked()).toBe("S-1");
  });

  it("sends no write for a click on a row's cell or name", async () => {
    await mount();
    await answered();
    const writes = [
      vi.spyOn(automationService, "takeManualControl").mockResolvedValue({} as never),
      vi.spyOn(automationService, "returnToAutopilot").mockResolvedValue({} as never),
      vi.spyOn(automationService, "pinShip").mockResolvedValue({} as never),
      vi.spyOn(automationService, "unpinShip").mockResolvedValue({} as never),
      vi.spyOn(fleetService, "navigate").mockResolvedValue({}),
      vi.spyOn(fleetService, "orbit").mockResolvedValue({}),
    ];
    fireEvent.click(within(rowOf("S-1")).getByTitle("10/40"));
    fireEvent.click(nameButton("S-2"));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    for (const write of writes) expect(write).not.toHaveBeenCalled();
  });

  it("is not marked while ships are ticked; a click then moves it silently and Clear shows it", async () => {
    await mount();
    await answered();
    const marked = () => within(screen.getByRole("table")).queryAllByRole("button", { pressed: true });
    const markedRows = () => document.querySelectorAll(".lcars-fleet__row--picked");
    tick("S-3");
    expect(marked()).toHaveLength(0);
    expect(markedRows()).toHaveLength(0);
    fireEvent.click(nameButton("S-1"));
    expect(marked()).toHaveLength(0);
    expect(markedRows()).toHaveLength(0);
    fireEvent.click(group().getByRole("button", { name: "Clear" }));
    expect(marked()).toEqual([nameButton("S-1")]);
    expect([...markedRows()]).toEqual([rowOf("S-1")]);
  });

  it("does not move for a tick, on the box or in its cell", async () => {
    await mount();
    await answered();
    tick("S-1");
    tick("S-1");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select S-2" }).closest("td") as HTMLElement);
    expect(picked()).toBe("S-3");
  });

  it("goes to the first shown row for good when a filter hides it, and is no card with no row", async () => {
    await mount();
    await answered();
    fireEvent.click(nameButton("S-1"));
    chooseSystem(/^X1-B 2$/);
    expect(picked()).toBe("S-3");
    chooseSystem(/^All systems$/);
    expect(picked()).toBe("S-3");
    act(() => { client.setQueryData(queryKeys.ships(), []); });
    await waitFor(() => { expect(screen.queryByRole("region", { name: "Ship" })).toBeNull(); });
  });

  it("says where it is, its work, what is wrong, its pin, fuel, cargo and links, with no control", async () => {
    await mount();
    await answered();
    expect(card().getByText("Docked at X1-B-A1")).toBeTruthy();
    expect(card().getByText("Idle pool")).toBeTruthy();
    expect(card().queryByText(/failed/)).toBeNull();
    fireEvent.click(nameButton("S-2"));
    // The picked ship, big, in the same livery as on the map and its own screen.
    expect(document.querySelector("[data-sprite]")?.getAttribute("data-sprite")).toBe(bigShipSpriteId("FRAME_PROBE", "S-2", {}));
    expect(card().getByText("Under way to X1-B-Z9")).toBeTruthy();
    expect(card().getByText("Mining · extract")).toBeTruthy();
    expect(card().getByText("failed 3× in a row")).toBeTruthy();
    expect(card().getByText("Pinned to Mining")).toBeTruthy();
    expect(card().getByTitle("50/100")).toBeTruthy();
    expect(card().getByTitle("10/40")).toBeTruthy();
    expect(card().getByRole("link", { name: "Open ship ›" }).getAttribute("href")).toBe("#/ship/S-2");
    expect(card().getByRole("link", { name: "Show on map ›" }).getAttribute("href")).toBe("#/system/X1-B/ship/S-2");
    expect(card().queryAllByRole("button")).toHaveLength(0);
  });
});

describe("the row", () => {
  it("says a failing and a pinned ship in the work column", async () => {
    await mount();
    await answered();
    expect(within(rowOf("S-2")).getByText("failed 3× in a row")).toBeTruthy();
    expect(within(rowOf("S-2")).getByText("pinned")).toBeTruthy();
    expect(rowOf("S-1").textContent).not.toMatch(/failed|pinned/);
  });

  it("says no failure for a task read without the counts", async () => {
    tasks["S-1"] = { taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-B1" } as ShipTask;
    await mount();
    await answered();
    expect(rowOf("S-1").textContent).not.toMatch(/failed/);
  });
});

describe("ticked ships", () => {
  it("turn the card into the group, names included; Clear empties the ticks and sends nothing", async () => {
    await mount();
    await answered();
    tick("S-1");
    expect(group().getByText("1 ship ticked")).toBeTruthy();
    tick("S-2");
    expect(group().getByText("2 ships ticked")).toBeTruthy();
    expect(group().getAllByRole("listitem").map((li) => li.textContent)).toEqual(["S-1", "S-2"]);
    expect(screen.queryByRole("region", { name: "Ship" })).toBeNull();
    fireEvent.click(nameButton("S-1"));
    const take = vi.spyOn(automationService, "takeManualControl");
    fireEvent.click(group().getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("region", { name: "Fleet actions" })).toBeNull();
    expect(picked()).toBe("S-1");
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Select S-2" }).checked).toBe(false);
    expect(take).not.toHaveBeenCalled();
    expect(fleetService.navigate).not.toHaveBeenCalled();
  });
});

describe("the system drop-down", () => {
  it("clears a hidden choice with the shown All systems", async () => {
    await mount();
    await answered();
    chooseSystem(/^X1-B 2$/);
    expect(screen.queryByRole("group", { name: "System" })).toBeNull();
    expect(screen.getByRole("button", { name: /^System/ }).textContent).toContain("X1-B 2");
    act(() => { client.setQueryData(queryKeys.ships(), [ship("S-1")]); });
    await waitFor(() => { expect(screen.getByRole("button", { name: /^System/ }).textContent).toContain("All systems"); });
    chooseSystem(/^All systems$/);
    act(() => { client.setQueryData(queryKeys.ships(), fleet); });
    await waitFor(() => { expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(4); });
  });
});

describe("the condition line of the picked ship (meta#528)", () => {
  const worn = (frame?: number, reactor?: number, engine?: number) => ({
    ...ship("S-1"),
    frame: { symbol: "FRAME_PROBE", condition: frame },
    reactor: { condition: reactor },
    engine: { condition: engine },
  }) as Ship;
  const line = () => card().getByText(/^Condition/).closest("p") as HTMLElement;
  const low = () => [...line().querySelectorAll(".lcars-fleet__low")].map((e) => e.textContent);
  const repair = () => card().queryByRole<HTMLAnchorElement>("link", { name: /Repair in Parts/ });

  it("shows frame, reactor and engine, a part under 50 % in the warning colour with the way to Parts", async () => {
    fleet = [worn(0.92, 0.88, 0.41)];
    await mount();
    expect(line().textContent).toBe("Condition · frame 92 % · reactor 88 % · engine 41 %");
    expect(low()).toEqual(["engine 41 %"]);
    expect(repair()?.getAttribute("href")).toBe("#/ship/S-1/parts");
    expect(repair()?.textContent).toBe("Engine under 50 % · Repair in Parts ›");
  });

  it("names every low part, rounds down, and does not warn at the threshold", async () => {
    fleet = [worn(0.499, 0.5, 0.2)];
    await mount();
    expect(line().textContent).toBe("Condition · frame 49 % · reactor 50 % · engine 20 %");
    expect(low()).toEqual(["frame 49 %", "engine 20 %"]);
    expect(repair()?.textContent).toBe("Frame and engine under 50 % · Repair in Parts ›");
  });

  it("has no link and no warning for a sound ship", async () => {
    fleet = [worn(1, 0.9, 0.8)];
    await mount();
    expect(low()).toEqual([]);
    expect(repair()).toBeNull();
  });

  it("shows a dash for a part without a value, and one dash for a ship with none", async () => {
    fleet = [worn(0.9, undefined, 0.8)];
    await mount();
    expect(line().textContent).toBe("Condition · frame 90 % · reactor — · engine 80 %");
    cleanup();
    fleet = [ship("S-1")];
    await mount();
    expect(line().textContent).toBe("Condition · —");
  });

  it("still has the knobs the Knobs tab read long after it was left", async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(automationService, "getKnobs").mockResolvedValue([]);
      const cache = new QueryClient();
      const view = renderHook(() => useKnobsQuery(), { wrapper: ({ children }) => <QueryClientProvider client={cache}>{children}</QueryClientProvider> });
      await act(() => vi.advanceTimersByTimeAsync(10));
      view.unmount();
      await act(() => vi.advanceTimersByTimeAsync(60 * 60_000));
      expect(cache.getQueryData(queryKeys.knobs())).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses the knob's threshold when the knobs were read, 0 switching the warning off, and reads no knobs itself", async () => {
    const knobs = vi.spyOn(automationService, "getKnobs");
    fleet = [worn(0.92, 0.88, 0.41)];
    await mount([{ name: "anomaly.shipConditionPercent", value: 30 }]);
    expect(low()).toEqual([]);
    cleanup();
    await mount([{ name: "anomaly.shipConditionPercent", value: 90 }]);
    expect(low()).toEqual(["reactor 88 %", "engine 41 %"]);
    expect(repair()?.textContent).toBe("Reactor and engine under 90 % · Repair in Parts ›");
    cleanup();
    await mount([{ name: "anomaly.shipConditionPercent", value: 0 }]);
    expect(low()).toEqual([]);
    expect(knobs).not.toHaveBeenCalled();
  });
});
