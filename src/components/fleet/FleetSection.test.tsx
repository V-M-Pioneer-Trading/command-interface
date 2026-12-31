import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Ship, type ShipsEarnings } from "../../api/agentService";
import { shipEarnings } from "../../testing/earnings";
import { formatTime } from "../autopilot/timeLabels";
import { automationService, type ShipTask } from "../../api/automationService";
import { ApiError } from "../../api/client";
import { queryKeys } from "../../hooks/queryKeys";
import { FleetSection } from "./FleetSection";

const operator = (isSignedIn: boolean): Operator => ({
  isLoaded: true,
  isSignedIn,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: () => false,
});

const ship = (symbol: string, system: string, extra: Partial<{ fuelCap: number; transit: boolean }> = {}) =>
  ({
    symbol,
    frame: { symbol: "FRAME_PROBE" },
    nav: {
      systemSymbol: system,
      waypointSymbol: `${system}-A1`,
      status: extra.transit ? "IN_TRANSIT" : "DOCKED",
      route: { destination: { symbol: `${system}-Z9` } },
    },
    fuel: { current: 50, capacity: extra.fuelCap ?? 100 },
    cargo: { units: 10, capacity: 40 },
  }) as Ship;
const task = (taskKind: ShipTask["taskKind"], phase = "EXTRACT") => ({ taskKind, phase, asteroidWaypoint: null }) as ShipTask;

// One read answers every ship: a ship with a task is in the answer, one with null is not. `readFails` rejects the whole read.
let tasks: Record<string, ShipTask | null>;
let readFails: boolean;
const FLEET = [
  ship("S-1", "X1-A"),
  ship("S-2", "X1-A"),
  ship("S-3", "X1-B"),
  ship("S-4", "X1-B"),
  ship("S-5", "X1-C", { fuelCap: 0 }),
];

let client: QueryClient;
const mount = (signedIn = true, waypoint?: string) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={operator(signedIn)}>
          <FleetSection {...(waypoint !== undefined && { waypoint })} />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
};

const rowsOf = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const block = (name: RegExp) => within(screen.getByRole("group", { name: "Kind of work" })).getByRole("button", { name });
/** The system blocks are in a drop-down (meta#405): opens it when it is closed. */
const systemBlock = (name: RegExp) => {
  if (screen.queryByRole("group", { name: "System" }) === null) fireEvent.click(screen.getByRole("button", { name: /^System/ }));
  return within(screen.getByRole("group", { name: "System" })).getByRole("button", { name });
};

// Spying again on a spied method returns the same spy, typed.
const getShips = () => vi.spyOn(agentService, "getShips");
const getShipTasks = () => vi.spyOn(automationService, "getShipTasks");
beforeEach(() => {
  tasks = { "S-1": task("mining"), "S-2": task("mining"), "S-3": task("scout", "TRAVEL"), "S-4": null, "S-5": null };
  readFails = false;
  vi.spyOn(agentService, "getShips").mockResolvedValue(FLEET);
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  // The bar's course count reads the autopilot snapshot (the same cache entry the band polls).
  vi.spyOn(automationService, "getStatus").mockResolvedValue({ mode: "shadow", status: "armed" });
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() =>
    readFails
      ? Promise.reject(new ApiError(500, "boom"))
      : Promise.resolve(Object.entries(tasks).flatMap(([shipSymbol, t]) => (t ? [{ ...t, shipSymbol }] : []))),
  );
});
afterEach(cleanup);

describe("FleetSection no-data states", () => {
  it("says Loading while the ships load", () => {
    getShips().mockReturnValue(new Promise(() => undefined));
    mount();
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("shows the error of a failing ships request", async () => {
    getShips().mockRejectedValue(new Error("agent-service down"));
    mount();
    expect(await screen.findByText("agent-service down")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows a signed-out visitor the fleet and its tasks, from reads that carry no token", async () => {
    mount(false);
    expect((await screen.findAllByText("S-1")).length).toBeGreaterThan(0);
    expect(getShips()).toHaveBeenCalledWith();
    await waitFor(() => { expect(getShipTasks()).toHaveBeenCalled(); });
    expect(screen.queryByText(/Sign in/)).toBeNull();
  });

  it.each([
    ["loading", () => getShips().mockReturnValue(new Promise(() => undefined))],
    ["failed", () => getShips().mockRejectedValue(new Error("agent-service down"))],
    ["empty", () => getShips().mockResolvedValue([])],
  ])("offers the Ships | Routes switch while the ship list is %s", async (_name, arrange) => {
    arrange();
    mount();
    await act(() => Promise.resolve());
    const views = screen.getByRole("group", { name: "View" });
    expect(within(views).getByRole("button", { name: "Routes" })).toBeTruthy();
    expect(screen.queryByText(/Fleet · \d/)).toBeNull();
  });

  it("shows No ships, with no bar and no filters, for an empty fleet", async () => {
    getShips().mockResolvedValue([]);
    mount();
    expect(await screen.findByText("No ships")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Kind of work" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("FleetSection opened at one waypoint (#/fleet/<waypoint>)", () => {
  const waypointBlock = () => within(screen.getByRole("group", { name: "Waypoint" }));

  it("lists only the ships at that waypoint and shows the filter next to kind and system", async () => {
    mount(true, "X1-A-A1");
    await screen.findByRole("table");
    expect(rowsOf().map((r) => r.textContent.slice(0, 3))).toEqual(["S-1", "S-2"]);
    expect(waypointBlock().getByRole("button", { name: "X1-A-A1 2" })).toBeTruthy();
    expect(screen.getByText("Fleet · 5 ships")).toBeTruthy();
  });

  it("clears with the All block", async () => {
    mount(true, "X1-A-A1");
    await screen.findByRole("table");
    fireEvent.click(waypointBlock().getByRole("button", { name: "All waypoints" }));
    expect(rowsOf()).toHaveLength(5);
    expect(screen.queryByRole("group", { name: "Waypoint" })).toBeNull();
  });

  it("has no waypoint filter when opened without one", async () => {
    mount();
    await screen.findByRole("table");
    expect(screen.queryByRole("group", { name: "Waypoint" })).toBeNull();
  });

  it("at a waypoint nobody is at any more draws the filter and an empty line naming it; All clears it", async () => {
    mount(true, "X1-Z-Z9");
    expect(await screen.findByText("No ships at X1-Z-Z9")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(waypointBlock().getByRole("button", { name: "X1-Z-Z9 0" })).toBeTruthy();
    fireEvent.click(waypointBlock().getByRole("button", { name: "All waypoints" }));
    expect(rowsOf()).toHaveLength(5);
    expect(screen.queryByRole("group", { name: "Waypoint" })).toBeNull();
  });
});

describe("FleetSection Manual kind (meta#191)", () => {
  it("counts a manual ship in the filter, labelled Manual with its tan dot, and filters to it", async () => {
    tasks["S-2"] = { ...task("mining"), manual: true, asteroidWaypoint: "X1-A-F1", contractId: null };
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(block(/^Manual 1$/)).toBeTruthy(); });
    expect(block(/^Mining 1$/)).toBeTruthy();
    expect(block(/^Manual 1$/).querySelector(".lcars-kind-dot--manual")).not.toBeNull();
    fireEvent.click(block(/^Manual 1$/));
    expect(rowsOf()).toHaveLength(1);
    expect(rowsOf()[0]?.textContent).toContain("S-2");
    expect(rowsOf()[0]?.textContent).toContain("Manual");
    expect(rowsOf()[0]?.textContent).not.toMatch(/extract/);
  });
});

describe("FleetSection idle pool (meta#198)", () => {
  it("counts mining 2, contract 1, scout 1, manual 1 and the two ships with no task as Idle pool 2, read-only", async () => {
    const fleet = ["S-1", "S-2", "S-3", "S-4", "S-5", "S-6", "S-7"].map((s) => ship(s, "X1-A"));
    vi.spyOn(agentService, "getShips").mockResolvedValue(fleet);
    tasks = {
      "S-1": task("mining"),
      "S-2": task("mining"),
      "S-3": { ...task("contract"), contractId: "C-1", asteroidWaypoint: null },
      "S-4": task("scout", "TRAVEL"),
      "S-5": { ...task("mining"), manual: true, asteroidWaypoint: "X1-A-F1", contractId: null },
      "S-6": { ...task("mining"), asteroidWaypoint: null, contractId: null }, // an idle row
      "S-7": null, // no row at all
    };
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(block(/^Idle pool 2$/)).toBeTruthy(); });
    for (const name of [/^Mining 2$/, /^Contract 1$/, /^Scout 1$/, /^Manual 1$/]) expect(block(name)).toBeTruthy();
    fireEvent.click(block(/^Idle pool 2$/));
    expect(rowsOf().map((r) => r.textContent)).toEqual([expect.stringContaining("S-6"), expect.stringContaining("S-7")]);
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("FleetSection rows", () => {
  it("shows a task, and Idle pool for a ship missing from the answer, no-task ships first", async () => {
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(screen.queryAllByText("Idle pool").length).toBeGreaterThan(0); });
    const text = rowsOf().map((r) => r.textContent);
    expect(text).toHaveLength(5);
    expect(text[0]).toContain("S-4");
    expect(text[0]).toContain("Idle pool");
    expect(text.find((t) => t.includes("S-1"))).toMatch(/Mining.*extract/);
    expect(text.find((t) => t.includes("S-3"))).toMatch(/Scout.*travel/);
    expect(text.find((t) => t.includes("S-5"))).toContain("Idle pool");
    expect(screen.getByText("Fleet · 5 ships")).toBeTruthy();
  });

  // TanStack keeps the old `data` of a read whose poll failed, with status "error": that is "not answered", not the old task.
  it("moves a ship whose task read succeeded and then failed to Task unknown", async () => {
    mount();
    await screen.findByRole("table");
    const row = () => rowsOf().find((r) => r.textContent.includes("S-1"));
    await waitFor(() => { expect(row()?.textContent).toMatch(/Mining/); });

    readFails = true;
    await act(() => client.refetchQueries({ queryKey: queryKeys.shipTasks() }));
    await waitFor(() => { expect(row()?.textContent).toMatch(/Task unknown/); });
    expect(row()?.textContent).not.toMatch(/Mining/);
  });

  it("links a picked ship to its page and shows — for a capacity of 0", async () => {
    mount();
    const name = await screen.findByRole("button", { name: "S-5" });
    fireEvent.click(name);
    expect(screen.getByRole("link", { name: "Open ship ›" }).getAttribute("href")).toBe("#/ship/S-5");
    const row = name.closest("tr");
    const cells = within(row as HTMLElement);
    expect(cells.getByText("—", { selector: "[data-gauge=fuel]" })).toBeTruthy();
    expect(cells.getByTitle("10/40")).toBeTruthy();
  });

  it("shows a tick box per row and one in the header, and no bar until a ship is ticked", async () => {
    mount();
    await screen.findByRole("table");
    expect(screen.getAllByRole("checkbox")).toHaveLength(FLEET.length + 1);
    expect(screen.queryByRole("region", { name: "Fleet actions" })).toBeNull();
  });
});

describe("FleetSection filters", () => {
  it("lists each kind and system with its count, All first", async () => {
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(block(/Idle pool/)).toBeTruthy(); });
    expect(block(/^All 5$/)).toBeTruthy();
    expect(block(/^Mining 2$/)).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Kind of work" })).queryByRole("button", { name: /^Contract/ })).toBeNull();
  });

  it("choosing a block makes the rows equal its count", async () => {
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(block(/Idle pool/)).toBeTruthy(); });
    systemBlock(/^All systems$/);
    const groups = screen.getAllByRole("group");
    expect(groups.length).toBeGreaterThanOrEqual(2);
    for (const name of [/^Mining 2$/, /^Scout 1$/, /^Idle pool 2$/]) {
      fireEvent.click(block(name));
      const n = Number(/(\d+)$/.exec(block(name).textContent)?.[1]);
      expect(rowsOf()).toHaveLength(n);
    }
    fireEvent.click(systemBlock(/^X1-A 2$/));
    expect(block(/Idle pool 2/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("No ships match")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    // the filters still work from the empty answer
    fireEvent.click(block(/^All 5$/));
    expect(rowsOf()).toHaveLength(2);
  });

  it("shows All when the last ship of the chosen kind goes, and the choice again when it returns", async () => {
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(block(/Idle pool/)).toBeTruthy(); });
    fireEvent.click(block(/^Scout 1$/));
    expect(rowsOf()).toHaveLength(1);

    act(() => { client.setQueryData(queryKeys.ships(), FLEET.filter((s) => s.symbol !== "S-3")); });
    await waitFor(() => { expect(rowsOf()).toHaveLength(4); });
    expect(block(/^All 4$/).getAttribute("aria-pressed")).toBe("true");

    act(() => { client.setQueryData(queryKeys.ships(), FLEET); });
    await waitFor(() => { expect(block(/^Scout 1$/)).toBeTruthy(); });
    expect(block(/^Scout 1$/).getAttribute("aria-pressed")).toBe("true");
    expect(rowsOf()).toHaveLength(1);
  });

  it("clears a hidden kind choice when the operator clicks the shown All, and keeps All when its ships return", async () => {
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(block(/Idle pool/)).toBeTruthy(); });
    fireEvent.click(block(/^Mining 2$/));
    expect(rowsOf()).toHaveLength(2);

    // every task read fails: each ship is Task unknown, so the chosen kind has no ship and All is shown
    readFails = true;
    await act(() => client.refetchQueries({ queryKey: queryKeys.shipTasks() }));
    await waitFor(() => { expect(block(/^All 5$/).getAttribute("aria-pressed")).toBe("true"); });
    expect(within(screen.getByRole("group", { name: "Kind of work" })).queryByRole("button", { name: /^Mining/ })).toBeNull();

    fireEvent.click(block(/^All 5$/));

    // the reads recover: the cleared choice must not come back
    readFails = false;
    await act(() => client.refetchQueries({ queryKey: queryKeys.shipTasks() }));
    await waitFor(() => { expect(block(/^Mining 2$/)).toBeTruthy(); });
    expect(block(/^All 5$/).getAttribute("aria-pressed")).toBe("true");
    expect(block(/^Mining 2$/).getAttribute("aria-pressed")).toBe("false");
    expect(rowsOf()).toHaveLength(5);
  });

  it("picks a kind fleet-wide while the chosen system is hidden, and ANDs the system again when its ships return", async () => {
    tasks["S-2"] = task("contract", "DELIVER");
    tasks["S-3"] = task("contract", "DELIVER");
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(block(/Idle pool/)).toBeTruthy(); });
    fireEvent.click(systemBlock(/^X1-B 2$/));
    expect(rowsOf()).toHaveLength(2);

    // the chosen system has no ship: All systems is shown
    act(() => { client.setQueryData(queryKeys.ships(), FLEET.filter((s) => s.nav.systemSymbol !== "X1-B")); });
    await waitFor(() => { expect(systemBlock(/^All systems$/).getAttribute("aria-pressed")).toBe("true"); });

    fireEvent.click(block(/^Contract 1$/));
    expect(rowsOf().map((r) => r.textContent)).toEqual([expect.stringContaining("S-2")]);

    // the system returns: its pick applies again, ANDed with the kind
    act(() => { client.setQueryData(queryKeys.ships(), FLEET); });
    await waitFor(() => { expect(systemBlock(/^X1-B 2$/).getAttribute("aria-pressed")).toBe("true"); });
    expect(block(/^Contract 2$/).getAttribute("aria-pressed")).toBe("true");
    expect(rowsOf().map((r) => r.textContent)).toEqual([expect.stringContaining("S-3")]);
  });

  it("clears a hidden system choice when the operator clicks the shown All systems, and keeps it when its ships return", async () => {
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(block(/Idle pool/)).toBeTruthy(); });
    fireEvent.click(systemBlock(/^X1-B 2$/));
    expect(rowsOf()).toHaveLength(2);

    act(() => { client.setQueryData(queryKeys.ships(), FLEET.filter((s) => s.nav.systemSymbol !== "X1-B")); });
    await waitFor(() => { expect(systemBlock(/^All systems$/).getAttribute("aria-pressed")).toBe("true"); });
    expect(rowsOf()).toHaveLength(3);

    fireEvent.click(systemBlock(/^All systems$/));

    act(() => { client.setQueryData(queryKeys.ships(), FLEET); });
    await waitFor(() => { expect(systemBlock(/^X1-B 2$/)).toBeTruthy(); });
    expect(systemBlock(/^All systems$/).getAttribute("aria-pressed")).toBe("true");
    expect(systemBlock(/^X1-B 2$/).getAttribute("aria-pressed")).toBe("false");
    expect(rowsOf()).toHaveLength(5);
  });
});

describe("Earned, the last 6 h (meta#477)", () => {
  const earned = () => vi.spyOn(agentService, "getShipEarnings");
  const LIMIT =
    "A contract's final payment counts for the ship of the last delivery; the payment on accepting belongs to no ship. Other ships that buy and deliver for it get no share, so they can read low or negative.";
  const since = `counting since ${formatTime("2026-12-29T09:05:00Z")}`;
  /** The Earned cell of each row, by ship. */
  const column = () => {
    const table = screen.getByRole("table");
    const at = within(table).getAllByRole("columnheader").findIndex((h) => h.textContent === "Earned");
    return Object.fromEntries(
      rowsOf().map((r) => [within(r).getByRole("button").textContent, within(r).getAllByRole("cell")[at]?.textContent]),
    );
  };
  const card = () => within(screen.getByRole("region", { name: "Ship" }));
  const cardValue = () => card().getByText("Earned, 6 h").nextElementSibling?.textContent;
  const open = async (data: ShipsEarnings) => {
    earned().mockResolvedValue(data);
    mount();
    await screen.findByRole("table");
    await waitFor(() => { expect(client.getQueryState(queryKeys.shipEarnings())?.status).toBe("success"); });
    await act(() => new Promise((r) => setTimeout(r, 10)));
  };

  it("shows a listed ship's net, and 0 for an unlisted one of a covered window", async () => {
    await open(shipEarnings(true, { "S-1": 12_500, "S-2": -340 }));
    expect(column()).toMatchObject({ "S-1": (12_500).toLocaleString(), "S-2": "-340", "S-3": "0" });
    expect(screen.queryByText(since)).toBeNull();
    expect(within(screen.getByRole("table")).getByRole("columnheader", { name: "Earned" }).getAttribute("title")).toBe(LIMIT);
    expect(card().getByText("Earned, 6 h").getAttribute("title")).toBe(LIMIT);
  });

  it("is a dash for an unlisted ship of an uncovered window, with the note once", async () => {
    await open(shipEarnings(false, { "S-1": 5 }));
    expect(column()).toMatchObject({ "S-1": "5", "S-3": "—" });
    expect(screen.getAllByText(since)).toHaveLength(1);
    expect(cardValue()).toMatch(/^(5|—)$/);
  });

  it("says nothing is counted yet without a ledger", async () => {
    await open({ ...shipEarnings(false), countsSince: null, labelledSince: null });
    expect(new Set(Object.values(column()))).toEqual(new Set(["—"]));
    expect(screen.getAllByText("nothing counted yet")).toHaveLength(1);
    expect(cardValue()).toBe("—");
  });

  it("is a dash while unanswered and after a failed refetch, never the old number", async () => {
    earned().mockReturnValue(new Promise(() => undefined));
    mount();
    await screen.findByRole("table");
    expect(new Set(Object.values(column()))).toEqual(new Set(["—"]));
    cleanup();

    await open(shipEarnings(true, { "S-1": 900 }));
    expect(column()["S-1"]).toBe("900");
    earned().mockRejectedValue(new ApiError(503, "busy"));
    await act(() => client.refetchQueries({ queryKey: queryKeys.shipEarnings() }));
    await waitFor(() => { expect(column()["S-1"]).toBe("—"); });
    expect(column()["S-3"]).toBe("—");
    expect(cardValue()).toBe("—");
  });
});
