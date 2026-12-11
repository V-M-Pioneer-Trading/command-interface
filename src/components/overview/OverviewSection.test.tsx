import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import { queryKeys } from "../../hooks/queryKeys";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Agent, type Ship } from "../../api/agentService";
import { automationService, type Anomaly, type ShipTask } from "../../api/automationService";
import { navigationService, type SystemWaypointsResponse } from "../../api/navigationService";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { AutopilotButton } from "../autopilot/AutopilotButton";
import { StatusTab } from "../autopilot/StatusTab";
import { OverviewSection } from "./OverviewSection";

const signedIn: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
};
const signedOut: Operator = { ...signedIn, isSignedIn: false, getToken: () => Promise.resolve(null), can: () => false };

const waypoints = {
  data: [
    { symbol: "X1-A-A1", type: "PLANET", x: 0, y: 0, traits: [] },
    { symbol: "X1-A-B2", type: "MOON", x: 0, y: 0, orbits: "X1-A-A1", traits: [] },
    { symbol: "X1-A-C3", type: "GAS_GIANT", x: 120, y: 80, traits: [] },
  ],
} as unknown as SystemWaypointsResponse;

const ship = (symbol: string, over: { system?: string; waypoint?: string; status?: string; destination?: string } = {}) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: over.system ?? "X1-A",
      waypointSymbol: over.waypoint ?? "X1-A-C3",
      status: over.status ?? "IN_ORBIT",
      flightMode: "CRUISE",
      route: {
        origin: { symbol: over.waypoint ?? "X1-A-C3" },
        destination: { symbol: over.destination ?? over.waypoint ?? "X1-A-C3" },
        departureTime: "2026-12-10T08:00:00.000Z",
        arrival: "2099-01-01T01:00:00.000Z",
      },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate" },
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40 },
  }) as unknown as Ship;

const task = (taskKind: ShipTask["taskKind"] = "mining", failureCount = 0) =>
  ({ shipSymbol: "x", taskKind, phase: "EXTRACT", failureCount, unrelatedFailureCount: 0 }) as ShipTask;

const anomaly = (dedupeKey: string, detectedAt: string, detail: Anomaly["detail"] = {}, type = "consecutive_failures"): Anomaly =>
  ({ id: `${dedupeKey}@${detectedAt}`, type, dedupeKey, detectedAt, detail, deliveredAt: null, deliveryAttempts: 0 });

interface World {
  agent: Partial<Agent> | "fail" | "pending";
  ships: Ship[];
  tasks: Record<string, ShipTask | null | "fail">;
  rollups: number[] | null | "fail";
  digest: Anomaly[] | null | "fail";
  status: { status: string; mode: string | null } | "fail";
}
let world: World;
const baseWorld = (): World => ({
  agent: { headquarters: "X1-A-A1", credits: 1 },
  ships: [ship("S-1")],
  tasks: { "S-1": task() },
  rollups: [1234.4, 100, 100],
  digest: [
    anomaly("ship-1", "2026-12-10T10:00:00Z", { shipSymbol: "S-1", reason: "stuck" }),
    anomaly("ship-1", "2026-12-10T09:00:00Z", { shipSymbol: "S-1", reason: "stuck" }),
    anomaly("fleet", "2026-12-10T08:00:00Z", {}, "earnings_stalled"),
  ],
  status: { status: "armed", mode: "shadow" },
});

let client: QueryClient;
function stub() {
  vi.spyOn(agentService, "getAgent").mockImplementation(() =>
    world.agent === "fail"
      ? Promise.reject(new Error("agent down"))
      : world.agent === "pending"
        ? new Promise(() => undefined)
        : Promise.resolve(world.agent as Agent),
  );
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(world.ships));
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  // One read answers every ship: a ship with a null task is not in the answer, and a "fail" fails the whole read.
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() => {
    const entries = Object.entries(world.tasks);
    if (entries.some(([, t]) => t === "fail")) return Promise.reject(new Error("task down"));
    return Promise.resolve(entries.flatMap(([shipSymbol, t]) => (t && t !== "fail" ? [{ ...t, shipSymbol }] : [])));
  });
  vi.spyOn(automationService, "getStatus").mockImplementation(() =>
    world.status === "fail" ? Promise.reject(new Error("down")) : Promise.resolve(world.status as never),
  );
  vi.spyOn(automationService, "getMetricsContext").mockImplementation(() =>
    world.rollups === "fail"
      ? Promise.reject(new Error("down"))
      : Promise.resolve(world.rollups === null ? null : ({ rollups: world.rollups.map((creditsPerHour, i) => ({ creditsPerHour, windowEnd: `2026-12-10T${String(12 - i).padStart(2, "0")}:00:00Z` })), events: [] } as never)),
  );
  vi.spyOn(automationService, "getAnomaliesDigest").mockImplementation(() =>
    world.digest === "fail"
      ? Promise.reject(new Error("down"))
      : Promise.resolve(world.digest === null ? null : { anomalies: world.digest, events: [] }),
  );
}

function mount(ui: ReactNode = <OverviewSection />, operator: Operator = signedIn) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={operator}>{ui}</OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
}

const band = () => {
  const el = document.querySelector<HTMLElement>(".lcars-overview-band");
  if (!el) throw new Error("no band");
  return el;
};
const bandValues = () => [...band().querySelectorAll(".lcars-overview-band__value")].map((e) => e.textContent);
const trigger = () => {
  const el = document.querySelector<HTMLButtonElement>(".lcars-autopilot__trigger");
  if (!el) throw new Error("no autopilot trigger");
  return el;
};
const menuFacts = () => [...document.querySelectorAll(".lcars-autopilot__facts dd")].map((d) => d.textContent);
const credits = (n: number) => `${n.toLocaleString()} cr/h`;
const tab = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const first = (container: HTMLElement, selector: string): Element => {
  const found = container.querySelector(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const waypointGroup = (container: HTMLElement, type: string): Element => {
  const found = [...container.querySelectorAll(".lcars-map__waypoint")].find((g) =>
    g.querySelector("use")?.getAttribute("href")?.startsWith(`#wp-${type}-`),
  );
  if (!found) throw new Error(`no ${type} on the map`);
  return found;
};

beforeEach(() => {
  world = baseWorld();
  window.location.hash = "#/overview";
  installMapSize();
  stub();
});
afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("OverviewSection status band", () => {
  it("shows the latest rollup with the mean of that read's rollups, the open problems, and the autopilot's state in words", async () => {
    mount();
    await waitFor(() => { expect(bandValues()).toEqual([credits(1234), "2"]); });
    expect(band().textContent).toContain(`Average of 3 rollups: ${credits(478)}`);
    expect(band().textContent).toContain("Armed · shadow");
    expect(band().textContent).toContain("Plans on schedule, sends no orders.");
  });

  it("is the autopilot menu's own answer: same numbers and words under one client, and the same dashes after a failed refetch", async () => {
    mount(<><OverviewSection /><AutopilotButton /></>);
    await waitFor(() => { expect(bandValues()).toEqual([credits(1234), "2"]); });
    fireEvent.click(trigger());
    await waitFor(() => { expect(menuFacts()).toEqual([credits(1234), "2"]); });
    expect(document.querySelector(".lcars-overview-band__state")?.textContent).toBe(document.querySelector(".lcars-autopilot__headline")?.textContent);
    expect(document.querySelector(".lcars-overview-band__cell--blue .lcars-overview-band__sub")?.textContent).toBe(
      document.querySelector(".lcars-autopilot__line")?.textContent,
    );

    world.rollups = "fail";
    world.digest = "fail";
    await act(() => client.refetchQueries());
    await waitFor(() => { expect(menuFacts()).toEqual(["—", "—"]); });
    expect(bandValues()).toEqual(["—", "—"]);
  });

  it("reads the metrics and the digest with no params, and adds no other key for them", async () => {
    mount();
    await waitFor(() => { expect(bandValues()).toEqual([credits(1234), "2"]); });
    const keys = client.getQueryCache().getAll().map((q) => q.queryKey);
    expect(keys.filter((k) => k[0] === "metricsContext")).toEqual([["metricsContext"]]);
    expect(keys.filter((k) => k[0] === "anomaliesDigest")).toEqual([["anomaliesDigest"]]);
    expect(keys.filter((k) => k[0] === "autopilotStatus")).toEqual([["autopilotStatus"]]);
    expect(automationService.getMetricsContext).toHaveBeenCalledWith(undefined);
    expect(automationService.getAnomaliesDigest).toHaveBeenCalledWith(undefined);
  });

  it("shows the same open-problem count in the band, the tab label, the cards and the Status tab", async () => {
    mount(<><OverviewSection /><StatusTab /></>);
    await waitFor(() => { expect(bandValues()[1]).toBe("2"); });
    fireEvent.click(tab("Problems · 2"));
    const cards = await screen.findAllByRole("listitem");
    expect(cards.filter((c) => c.classList.contains("lcars-overview-problems__card"))).toHaveLength(2);
    expect(await screen.findByText("2 open")).toBeTruthy();
  });

  it("shows the latest credits per hour the Status chart draws as its newest point, for the same rollups", async () => {
    const { container } = mount(<><OverviewSection /><StatusTab /></>);
    await waitFor(() => { expect(bandValues()[0]).toBe(credits(1234)); });
    // The chart reads the rollups newest first and draws them oldest first: its newest point is the last one, and the band's number is that point.
    const chart = await waitFor(() => first(container, ".lcars-credits-chart"));
    expect(chart.querySelector(".lcars-credits-chart__end-label")?.textContent).toBe("1.2K");
    expect([...chart.querySelectorAll(".lcars-credits-chart__table li")].map((li) => li.lastElementChild?.textContent)).toEqual(["100/hr", "100/hr", "1.2K/hr"]);
  });

  it.each([
    ["no rollups", { rollups: [], digest: null }],
    ["a null answer", { rollups: null, digest: null }],
    ["failed reads", { rollups: "fail" as const, digest: "fail" as const }],
  ])("shows dashes, never 0, for %s", async (_name, over) => {
    world = { ...world, ...over };
    mount();
    await waitFor(() => { expect(automationService.getAnomaliesDigest).toHaveBeenCalled(); });
    await waitFor(() => { expect(automationService.getMetricsContext).toHaveBeenCalled(); });
    await waitFor(() => { expect(band().textContent).toContain("Armed · shadow"); });
    expect(bandValues()).toEqual(["—", "—"]);
    expect(band().textContent).toContain("Average —");
    expect(band().textContent).not.toContain("None in the digest");
    // Red means a problem, not "no answer".
    expect(first(band(), ".lcars-overview-band__cell--grey").textContent).toContain("Open problems");
    expect(band().querySelector(".lcars-overview-band__cell--problems")).toBeNull();
  });

  it("says a status that has not arrived is unknown, in words", async () => {
    world.status = "fail";
    mount();
    await waitFor(() => { expect(band().textContent).toContain("Autopilot status unknown"); });
  });

  it("shows 0 only for a digest that answered with no problems", async () => {
    world.digest = [];
    mount();
    await waitFor(() => { expect(bandValues()[1]).toBe("0"); });
    expect(band().textContent).toContain("None in the digest");
  });
});

describe("OverviewSection map", () => {
  it("opens the System map of the home system on a ship click, a waypoint click, Enter and Space", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });

    fireEvent.click(first(container, ".lcars-map__ship"));
    expect(window.location.hash).toBe("#/system/X1-A");
    window.location.hash = "#/overview";
    fireEvent.click(waypointGroup(container, "GAS_GIANT"));
    expect(window.location.hash).toBe("#/system/X1-A");
    window.location.hash = "#/overview";
    fireEvent.keyDown(screen.getByRole("button", { name: "X1-A-C3 · GAS_GIANT" }), { key: "Enter" });
    expect(window.location.hash).toBe("#/system/X1-A");
    window.location.hash = "#/overview";
    fireEvent.keyDown(screen.getByRole("button", { name: "S-1 · in orbit" }), { key: " " });
    expect(window.location.hash).toBe("#/system/X1-A");
  });

  it("does nothing on a click on empty map", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    fireEvent.click(first(container, "svg.lcars-system-map__svg"));
    expect(window.location.hash).toBe("#/overview");
  });

  it("encodes the home system symbol in the hash it opens and in the Full map link", async () => {
    world.agent = { headquarters: "X1-A B/C-A1" };
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    expect(navigationService.getSystemWaypoints).toHaveBeenCalledWith("X1-A B/C", "tok");
    expect(screen.getByRole("link", { name: "Full map ›" }).getAttribute("href")).toBe("#/system/X1-A%20B%2FC");
    fireEvent.click(waypointGroup(container, "PLANET"));
    expect(window.location.hash).toBe("#/system/X1-A%20B%2FC");
  });

  it("draws only the ships of the home system, with no mark on any of them", async () => {
    world.ships = [ship("S-1"), ship("S-FAR", { system: "X1-Z", waypoint: "X1-Z-A1" })];
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__ship")).toHaveLength(1); });
    expect(container.querySelector(".lcars-map__ring")).toBeNull();
  });

  it("puts the map and the right panel in the section's body grid", async () => {
    const { container } = mount();
    await waitFor(() => { expect(container.querySelectorAll(".lcars-map__waypoint")).toHaveLength(3); });
    expect(container.querySelector(".lcars-overview__body > .lcars-overview-map .lcars-system-map__canvas")).not.toBeNull();
    expect(container.querySelector(".lcars-overview__body > .lcars-overview__aside")).not.toBeNull();
  });

  it.each([
    ["signed out", () => { /* no change */ }, "Sign in to see your home system."],
    ["loading", () => { world.agent = "pending"; }, "Loading…"],
    ["a failed agent read", () => { world.agent = "fail"; }, "agent down"],
    ["no headquarters", () => { world.agent = { headquarters: "" }; }, "No home system known."],
  ])("says so, without throwing, when there is no system to draw: %s", async (name, change, words) => {
    change();
    const { container } = mount(<OverviewSection />, name === "signed out" ? signedOut : signedIn);
    expect(await within(container.querySelector<HTMLElement>(".lcars-overview-map") ?? container).findByText(words)).toBeTruthy();
    expect(container.querySelector(".lcars-system-map__canvas")).toBeNull();
    // The rest of the screen is still there.
    expect(band()).toBeTruthy();
  });

  it("says when the home system has no waypoints", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue({ data: [] } as unknown as SystemWaypointsResponse);
    mount();
    expect(await screen.findByText("No waypoints known for X1-A")).toBeTruthy();
  });
});

describe("OverviewSection tabs", () => {
  it("shows Activity first, with the count in the Problems label, and exactly two tabs", async () => {
    mount();
    expect(await screen.findByText("Ships worth a look")).toBeTruthy();
    expect(tab("Activity").getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => { expect(tab(/^Problems/).textContent).toBe("Problems · 2"); });
    expect(document.querySelectorAll(".lcars-overview__aside .lcars-joined__block")).toHaveLength(2);
    expect(screen.queryByText(/Plan changes/i)).toBeNull();
    expect(screen.queryByText(/By route/i)).toBeNull();
    expect(screen.queryByText(/chat/i)).toBeNull();
  });

  it("shows a dash in the Problems label until the digest has answered", async () => {
    world.digest = "fail";
    mount();
    await waitFor(() => { expect(client.getQueryState(queryKeys.anomaliesDigest())?.status).toBe("error"); });
    expect(tab(/^Problems/).textContent).toBe("Problems · —");
  });

  it("mounts only the chosen tab", async () => {
    mount();
    await screen.findByText("Ships worth a look");
    fireEvent.click(tab(/^Problems/));
    expect(await screen.findByText("Consecutive failures")).toBeTruthy();
    expect(screen.queryByText("Ships worth a look")).toBeNull();
    fireEvent.click(tab("Activity"));
    expect(await screen.findByText("Ships worth a look")).toBeTruthy();
    expect(screen.queryByText("Consecutive failures")).toBeNull();
  });
});

describe("OverviewSection Activity", () => {
  it("draws the fleet's kinds as counts, and lists the ships worth a look with their place, linked to the ship", async () => {
    world.ships = [ship("S-1"), ship("S-2"), ship("S-3", { status: "IN_TRANSIT", waypoint: "X1-A-A1", destination: "X1-A-C3" })];
    world.tasks = { "S-1": task("mining", 2), "S-2": null, "S-3": task("scout") };
    mount();
    await waitFor(() => { expect(screen.getAllByRole("link", { name: /^S-/ })).toHaveLength(3); });
    const rows = screen.getAllByRole("link", { name: /^S-/ });
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(["#/ship/S-1", "#/ship/S-2", "#/ship/S-3"]);
    expect(rows[0]?.textContent).toContain("Failed 2× in a row");
    expect(rows[0]?.textContent).toContain("X1-A-C3");
    expect(rows[1]?.textContent).toContain("No task");
    expect(rows[2]?.textContent).toContain("→ X1-A-C3");
    expect(screen.getByText(/3 of 3/)).toBeTruthy();
    const legend = [...document.querySelectorAll(".lcars-overview-activity__legend-item")].map((e) => e.textContent);
    expect(legend).toEqual(["1Mining", "1Scout", "1No task"]);
    expect(screen.getByRole("link", { name: "Open the full fleet list ›" }).getAttribute("href")).toBe("#/fleet");
  });

  it("encodes a ship symbol in its link", async () => {
    world.ships = [ship("A/B #1")];
    world.tasks = { "A/B #1": null };
    mount();
    expect((await screen.findByRole("link", { name: /^A\/B #1/ })).getAttribute("href")).toBe("#/ship/A%2FB%20%231");
  });

  it("never calls a task read that did not answer 'No task'", async () => {
    world.tasks = { "S-1": "fail" };
    mount();
    await waitFor(() => { expect(automationService.getShipTasks).toHaveBeenCalled(); });
    expect(await screen.findByText(/No ship stands out; 1 task read has not answered/)).toBeTruthy();
    expect(screen.queryByText("No task")).toBeNull();
    expect(document.querySelector(".lcars-overview-activity__legend")?.textContent).toBe("1Task unknown");
  });

  it.each([
    ["signed out", () => { /* no change */ }, "Sign in to see the fleet.", signedOut],
    ["no ships", () => { world.ships = []; }, "No ships", signedIn],
  ])("says so for %s", async (_name, change, words, operator) => {
    change();
    mount(<OverviewSection />, operator);
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("shows the error, not an empty fleet, when the ships read failed", async () => {
    vi.spyOn(agentService, "getShips").mockRejectedValue(new Error("fleet down"));
    mount();
    expect(await screen.findByText("fleet down")).toBeTruthy();
    expect(screen.queryByText("No ships")).toBeNull();
  });
});

describe("OverviewSection Problems", () => {
  const open = async () => {
    mount();
    fireEvent.click(tab(/^Problems/));
    await screen.findByText("Earnings stalled");
  };

  it("shows one card per problem, newest first, with what, where and since when", async () => {
    await open();
    const cards = [...document.querySelectorAll(".lcars-overview-problems__card")];
    expect(cards.map((c) => c.querySelector(".lcars-overview-problems__type")?.textContent)).toEqual(["Consecutive failures", "Earnings stalled"]);
    const shipCard = cards[0] as HTMLElement;
    expect(within(shipCard).getByText("S-1 · X1-A-C3")).toBeTruthy();
    // "Since" is the older of the key's two rows, not the newest.
    expect(within(shipCard).getByText(new Date("2026-12-10T09:00:00Z").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }))).toBeTruthy();
    expect(within(shipCard).getByRole("link", { name: "Open S-1 ›" }).getAttribute("href")).toBe("#/ship/S-1");
    const fleetCard = cards[1] as HTMLElement;
    expect(within(fleetCard).getByText("Whole fleet")).toBeTruthy();
    expect(within(fleetCard).queryByRole("link")).toBeNull();
  });

  it("encodes a ship symbol in the link, and names a ship that is not in the read by its symbol", async () => {
    world.digest = [anomaly("a", "2026-12-10T10:00:00Z", { shipSymbol: "A/B #1" })];
    mount();
    fireEvent.click(tab(/^Problems/));
    expect((await screen.findByRole("link", { name: "Open A/B #1 ›" })).getAttribute("href")).toBe("#/ship/A%2FB%20%231");
    expect(screen.getByText("A/B #1")).toBeTruthy();
  });

  it.each([
    ["a null answer", () => { world.digest = null; }, "Anomaly detection isn't configured on this deployment (no webhook set)."],
    ["a failed read", () => { world.digest = "fail"; }, "down"],
    ["no problems", () => { world.digest = []; }, "No open problems"],
  ])("keeps %s apart from the others", async (_name, change, words) => {
    change();
    mount();
    fireEvent.click(tab(/^Problems/));
    expect(await screen.findByText(words)).toBeTruthy();
  });
});

describe("OverviewSection Problems in words", () => {
  const stalled = { reasons: ["no_earnings"], status: "armed", windowMinutes: 60, lastEarnedAt: null };
  const open = async () => {
    world.digest = [anomaly("fleet", "2026-12-10T08:00:00Z", stalled, "earnings_stalled")];
    mount();
    fireEvent.click(tab(/^Problems/));
    await screen.findByText("Earnings stalled");
  };

  it("says what the problem is in one sentence and shows no key=value blob", async () => {
    await open();
    const card = document.querySelector<HTMLElement>(".lcars-overview-problems__card");
    if (!card) throw new Error("no card");
    expect(within(card).getByText("Nothing sold in the last 60 min")).toBeTruthy();
    expect(card.textContent).not.toMatch(/\w+=\S/);
    expect(card.textContent).not.toContain("reasons");
  });

  it("opens the full detail, pretty printed, only on a click", async () => {
    await open();
    expect(document.querySelector("pre")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details: Earnings stalled" }));
    expect(document.querySelector("pre")?.textContent).toBe(JSON.stringify(stalled, null, 2));
  });

  it("falls back to the type with spaces for an unknown type, with no sentence", async () => {
    world.digest = [anomaly("x", "2026-12-10T08:00:00Z", { foo: 1 }, "brand_new_thing")];
    mount();
    fireEvent.click(tab(/^Problems/));
    // Boundary: `closest("li")` is the problem card's own list item in this markup.
    const card = (await screen.findByText("Brand new thing")).closest("li") as HTMLElement;
    expect(card.textContent).not.toMatch(/\w+=\S/);
    expect(card.textContent).not.toContain("foo");
  });
});
