import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import {
  LOG_IN_REASON,
  NO_ADVISE_SCOPE_REASON,
  NO_CONTROL_SCOPE_REASON,
  OperatorContext,
  type Operator,
} from "../../context/OperatorContext";
import { fleetEarnings } from "../../testing/earnings";
import { agentService, type Ship } from "../../api/agentService";
import {
  automationService,
  type Anomaly,
  type CalibratedModel,
  type EventLogEntry,
  type Knob,
  type ShipTask,
} from "../../api/automationService";
import { ApiError } from "../../api/client";
import { queryKeys } from "../../hooks/queryKeys";
import { AlertBanner } from "../layout/AlertBanner";
import type { AutopilotTab } from "../../routing/route";
import { AutopilotSection } from "./AutopilotSection";

const signedIn = (scopes: string[]): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (s) => scopes.includes(s),
});
const signedOut: Operator = { ...signedIn([]), isSignedIn: false, getToken: () => Promise.resolve(null) };

function mount(tab: AutopilotTab, operator: Operator = signedIn(["planner:advise"])) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <AlertBanner />
        <OperatorContext.Provider value={operator}>
          <AutopilotSection tab={tab} />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
  return client;
}

const ship = (symbol: string) =>
  ({
    symbol,
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-A1", status: "DOCKED", route: { destination: { symbol: "X1-A-Z9" } } },
    fuel: { current: 1, capacity: 1 },
    cargo: { units: 0, capacity: 1 },
  }) as Ship;
// The spec types `type` as the eight emitted names; these tests also feed names it does not list, which the UI handles on purpose.
const anomaly = (dedupeKey: string, over: Partial<Omit<Anomaly, "type">> & { type?: string } = {}): Anomaly => ({
  id: `${dedupeKey}-${String(Math.random())}`,
  type: "earnings_stalled",
  dedupeKey,
  detectedAt: "2026-12-10T10:00:00Z",
  detail: { minutes: 60 },
  deliveredAt: null,
  deliveryAttempts: 2,
  acknowledgement: null,
  ...over,
} as Anomaly);
const event = (id: string, type: string, occurredAt = "2026-12-10T10:00:00Z"): EventLogEntry => ({ id, type, occurredAt, detail: {} });
const knob = (name: string, value: number): Knob =>
  ({ name, class: "model", value, default: value, min: 0, max: 1000, description: "" });
const model = (over: Partial<CalibratedModel["provenance"]> = {}, byWaypoint: Record<string, number> = {}): CalibratedModel => ({
  creditsPerCycleByWaypoint: byWaypoint,
  fleetCreditsPerCycle: 5000,
  speedUnitsPerHour: 30,
  overheadHours: 0.3,
  fuelCreditsPerUnitDistance: 5,
  provenance: {
    waypointsWithOwnAverage: [],
    refuelSampleCount: 0,
    flightSampleCount: 0,
    miningSampleCount: 0,
    fuel: "prior",
    overhead: "prior",
    speed: "prior",
    creditsPerCycle: "prior",
    ...over,
  },
});
const task = (taskKind: ShipTask["taskKind"], phase: string, asteroidWaypoint: string | null) =>
  ({ taskKind, phase, asteroidWaypoint }) as ShipTask;

// The Status tab's list of rows and the card of the picked one.
const list = () => within(screen.getByRole("region", { name: "Problems and plan" }));
const rowOf = (text: string) => list().getByText(text).closest("button") as HTMLElement;
const card = (name: "Problem" | "Ship") => screen.getByRole("region", { name });


beforeEach(() => {
  vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([]));
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue({ anomalies: [], events: [] });
  vi.spyOn(automationService, "getKnobs").mockResolvedValue([]);
  vi.spyOn(automationService, "getPlannerModel").mockResolvedValue(model());
  vi.spyOn(automationService, "getEvents").mockResolvedValue([]);
  vi.spyOn(agentService, "getShips").mockResolvedValue([]);
  window.location.hash = "#/autopilot/status";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AutopilotSection tabs", () => {
  it("shows the four tabs with the current one chosen, and mounts only that tab's reads", async () => {
    mount("log");
    const tabs = screen.getByRole("group", { name: "Autopilot tab" });
    expect(within(tabs).getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["Status", "false"],
      ["Knobs", "false"],
      ["Log", "true"],
      ["Routines", "false"],
    ]);
    await screen.findByText("No events yet");
    expect(automationService.getEvents).toHaveBeenCalledWith(200);
    expect(agentService.getFleetEarnings).not.toHaveBeenCalled();
    expect(automationService.getKnobs).not.toHaveBeenCalled();
    expect(automationService.getPlannerModel).not.toHaveBeenCalled();
  });

  it("a tab click sets the hash, so it is a history entry", () => {
    mount("status");
    fireEvent.click(screen.getByRole("button", { name: "Knobs" }));
    expect(window.location.hash).toBe("#/autopilot/knobs");
  });

  it("a click on the chosen tab does nothing", () => {
    window.location.hash = "#/autopilot/status";
    mount("status");
    fireEvent.click(screen.getByRole("button", { name: "Status" }));
    expect(window.location.hash).toBe("#/autopilot/status");
  });
});

describe("the Knobs tab's reads", () => {
  it("are not made while another tab shows", async () => {
    mount("status");
    await screen.findByText("No open problems");
    expect(automationService.getPlannerModel).not.toHaveBeenCalled();
    expect(automationService.getEvents).not.toHaveBeenCalled();
  });

  it("are made while Knobs shows", async () => {
    mount("knobs");
    await vi.waitFor(() => { expect(automationService.getPlannerModel).toHaveBeenCalled(); });
    expect(automationService.getEvents).toHaveBeenCalledWith(200);
  });
});

describe("AutopilotSection Replan now", () => {
  it.each(["status", "knobs", "log"] as const)("is beside the tabs on %s", (tab) => {
    mount(tab);
    expect(screen.getByRole("button", { name: "Replan now" })).toBeTruthy();
  });

  it("is disabled with the log-in reason when signed out", () => {
    mount("status", signedOut);
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Replan now" });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(LOG_IN_REASON);
  });

  it("is disabled with the scope reason without planner:advise", () => {
    mount("status", signedIn(["fleet:control"]));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Replan now" });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(NO_ADVISE_SCOPE_REASON);
  });

  it("sends one replan with the session token, no confirmation, and says it was requested", async () => {
    const replan = vi.spyOn(automationService, "replan").mockResolvedValue({ requested: true });
    mount("status");
    fireEvent.click(screen.getByRole("button", { name: "Replan now" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/^Replan requested at \d{1,2}[:.]\d{2}/);
    expect(replan).toHaveBeenCalledTimes(1);
    expect(replan).toHaveBeenCalledWith("t");
  });

  it("alerts that a deployment without a fleet scheduler has no replan, on a 404", async () => {
    vi.spyOn(automationService, "replan").mockResolvedValue(null);
    mount("status");
    fireEvent.click(screen.getByRole("button", { name: "Replan now" }));
    expect((await screen.findByText("Replan needs the fleet scheduler; this deployment has none.")).closest(".lcars-alert--error")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("alerts the message of any other error", async () => {
    vi.spyOn(automationService, "replan").mockRejectedValue(new ApiError(403, "Needs planner:advise"));
    mount("status");
    fireEvent.click(screen.getByRole("button", { name: "Replan now" }));
    expect((await screen.findByText("Needs planner:advise")).closest(".lcars-alert--error")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("Status tab", () => {
  it("shows one problem per dedupeKey with how often it fired and whether it was delivered", async () => {
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue({
      anomalies: [
        anomaly("a", { detectedAt: "2026-12-10T09:00:00Z", deliveredAt: "2026-12-10T09:01:00Z" }),
        anomaly("a"),
        anomaly("a"),
        anomaly("a"),
        anomaly("b", { type: "ship_idle", deliveredAt: "2026-12-10T10:01:00Z", detectedAt: "2026-12-10T10:30:00Z" }),
      ],
      events: [],
    });
    mount("status");
    const problems = await screen.findAllByRole("listitem");
    expect(problems).toHaveLength(2);
    expect(screen.getByText("2 open")).toBeTruthy();
    const [b, a] = problems.map((li) => within(li).getByRole("button"));
    expect(b?.textContent).toContain("Ship idle");
    expect(card("Problem").textContent).toContain("fired 1×");
    expect(card("Problem").textContent).toContain("Delivered to the supervisor");
    expect(a?.textContent).toContain("Earnings stalled");
    fireEvent.click(rowOf("Earnings stalled"));
    expect(card("Problem").textContent).toContain("fired 4×");
    // The newest row of the group says it is still pending, whatever the older ones say.
    expect(card("Problem").textContent).toContain("Not delivered to the supervisor: 2 tries failed");
  });

  it("says there are no open problems for an answered, empty digest", async () => {
    mount("status");
    expect(await screen.findByText("No open problems")).toBeTruthy();
    expect(screen.getByText("0 open")).toBeTruthy();
  });

  it("says anomaly detection is not configured for a 404, not 'No open problems'", async () => {
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
    mount("status");
    expect(await screen.findByText(/Anomaly detection isn't configured/)).toBeTruthy();
    expect(screen.queryByText("No open problems")).toBeNull();
  });

  it("reads the digest with no params, the band's call", async () => {
    mount("status");
    await screen.findByText("No open problems");
    expect(automationService.getAnomaliesDigest).toHaveBeenCalledWith(undefined);
  });

  it("says so in the chart's place while no hour is covered", async () => {
    mount("status");
    expect(await screen.findByText("No covered hour yet")).toBeTruthy();
  });

  it("shows the plan by ship: link, task, phase and target; 'Idle pool' only for a 404, 'Task unknown' for a read that failed", async () => {
    vi.spyOn(agentService, "getShips").mockResolvedValue([ship("S-10"), ship("S-2"), ship("S-3"), ship("S-4")]);
    const tasks: Record<string, ShipTask> = {
      "S-2": task("mining", "TRAVEL_TO_ASTEROID", "X1-A-B7"),
      "S-3": task("scout", "WAIT", null),
    };
    vi.spyOn(automationService, "getShipTasks").mockResolvedValue(Object.entries(tasks).map(([shipSymbol, t]) => ({ ...t, shipSymbol })));
    mount("status");
    await vi.waitFor(() => { expect(screen.queryAllByText(/Idle pool/, { selector: "button *" })).toHaveLength(2); });
    const rows = list().getAllByRole("listitem").map((li) => within(li).getByRole("button"));
    expect(rows.map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ["S-2", "Docked at X1-A-A1", "Mining · travel to asteroid"],
      ["S-3", "Docked at X1-A-A1", "Scout · wait"],
      ["S-4", "Docked at X1-A-A1", "Idle pool · —"],
      ["S-10", "Docked at X1-A-A1", "Idle pool · —"],
    ]);
    const targets = ["S-2", "S-3", "S-4", "S-10"].map((symbol) => {
      fireEvent.click(rowOf(symbol));
      return within(card("Ship")).getByText("Target").nextElementSibling?.textContent;
    });
    expect(targets).toEqual(["X1-A-B7", "No target yet", "—", "—"]);
    fireEvent.click(rowOf("S-2"));
    expect(within(card("Ship")).getByRole("link", { name: "Open ship ›" }).getAttribute("href")).toBe("#/ship/S-2");
  });

  it("says 'Task unknown' for every ship when the task read failed, never 'Idle pool'", async () => {
    vi.spyOn(agentService, "getShips").mockResolvedValue([ship("S-1"), ship("S-2")]);
    vi.spyOn(automationService, "getShipTasks").mockRejectedValue(new ApiError(500, "boom"));
    mount("status");
    await vi.waitFor(() => { expect(screen.queryAllByText(/Task unknown/, { selector: "button *" })).toHaveLength(2); });
    expect(screen.queryByText(/Idle pool/)).toBeNull();
  });

  it("never says 'Idle pool' while the task read has not answered", async () => {
    vi.spyOn(agentService, "getShips").mockResolvedValue([ship("S-1")]);
    vi.spyOn(automationService, "getShipTasks").mockReturnValue(new Promise(() => undefined));
    mount("status");
    await vi.waitFor(() => { expect(list().getAllByRole("listitem")).toHaveLength(1); });
    expect(rowOf("S-1").textContent).toContain("Task unknown");
    expect(screen.queryByText(/Idle pool/)).toBeNull();
  });

  it("shows a signed-out visitor the fleet's plan, with the ships read sent with no token", async () => {
    mount("status", signedOut);
    await waitFor(() => { expect(agentService.getShips).toHaveBeenCalledWith(); });
    expect(screen.queryByText(/Sign in/)).toBeNull();
  });
});

describe("Knobs tab in the section", () => {
  it("shows the knobs and takes the class switch", async () => {
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob("fuel.creditsPerUnitDistancePrior", 5)]);
    mount("knobs");
    expect(await screen.findByRole("group", { name: "Knob class" })).toBeTruthy();
  });
});

describe("Log tab", () => {
  const events = [
    event("1", "planner_assignment"),
    event("2", "knob_changed"),
    event("3", "planner_assignment"),
  ];

  it("lists the events in the order the API sends them, newest first", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue(events);
    mount("log");
    await screen.findAllByText("Planner assignment");
    const types = [...document.querySelectorAll(".lcars-event-feed__type")].map((e) => e.textContent);
    expect(types).toEqual(["Planner assignment", "Knob changed", "Planner assignment"]);
  });

  const pills = (filter: HTMLElement) => within(filter).getAllByRole("button").map((b) => b.textContent);
  const feedTypes = () => [...document.querySelectorAll(".lcars-event-feed__type")].map((e) => e.textContent);

  it("filters by event group: All, the four groups, counts, client side", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue(events);
    mount("log");
    const filter = await screen.findByRole("group", { name: "Event group" });
    expect(pills(filter)).toEqual(["All 3", "Lifecycle 0", "Planner 3", "Ships 0", "Problems 0"]);
    fireEvent.click(within(filter).getByRole("button", { name: "Planner 3" }));
    expect(feedTypes()).toEqual(["Planner assignment", "Knob changed", "Planner assignment"]);
    expect(automationService.getEvents).toHaveBeenCalledTimes(1);
  });

  it("draws Other last, only when an event falls in it", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue([event("1", "brand_new_thing"), event("2", "armed")]);
    mount("log");
    const filter = await screen.findByRole("group", { name: "Event group" });
    expect(pills(filter)).toEqual(["All 2", "Lifecycle 1", "Planner 0", "Ships 0", "Problems 0", "Other 1"]);
    fireEvent.click(within(filter).getByRole("button", { name: "Other 1" }));
    expect(feedTypes()).toEqual(["Brand new thing"]);
  });

  it("draws the group filter loose, so it wraps as separate pills with no shared outline", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue(events);
    mount("log");
    const filter = await screen.findByRole("group", { name: "Event group" });
    expect(filter.classList.contains("lcars-joined--loose")).toBe(true);
    expect(within(filter).getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false", "false", "false", "false"]);
  });

  it("keeps a chosen group whose pill is drawn, with no events, and says 'No events yet'", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue(events);
    mount("log");
    fireEvent.click(await screen.findByRole("button", { name: "Ships 0" }));
    expect(screen.getByRole("button", { name: "Ships 0" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("No events yet")).toBeTruthy();
  });

  it("shows All when Other is chosen and has no events, and applies Other again when they return", async () => {
    const other = [event("1", "brand_new_thing"), event("2", "armed")];
    const getEvents = vi.spyOn(automationService, "getEvents").mockResolvedValue(other);
    const client = mount("log");
    fireEvent.click(await screen.findByRole("button", { name: "Other 1" }));
    getEvents.mockResolvedValue([event("3", "armed")]);
    await client.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    await vi.waitFor(() => { expect(screen.queryByRole("button", { name: /^Other/ })).toBeNull(); });
    expect(screen.getByRole("button", { name: "All 1" }).getAttribute("aria-pressed")).toBe("true");
    expect(feedTypes()).toEqual(["Armed"]);
    getEvents.mockResolvedValue(other);
    await client.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    await vi.waitFor(() => { expect(screen.getByRole("button", { name: "Other 1" }).getAttribute("aria-pressed")).toBe("true"); });
    expect(feedTypes()).toEqual(["Brand new thing"]);
  });

  it("says 'No events yet' for an answered, empty log", async () => {
    mount("log");
    expect(await screen.findByText("No events yet")).toBeTruthy();
  });

  it("shows the error of a failed read", async () => {
    vi.spyOn(automationService, "getEvents").mockRejectedValue(new ApiError(500, "events down"));
    mount("log");
    expect(await screen.findByText("events down")).toBeTruthy();
    expect(screen.queryByText("No events yet")).toBeNull();
  });
});

// The planner's flat layout (mine, none): the ship and the scores sit at the top of `detail`.
const decision = (id: string, occurredAt: string, over: Record<string, unknown> = {}, type = "planner_shadow_assignment"): EventLogEntry => ({
  id,
  type,
  occurredAt,
  detail: {
    chosenKind: "mine",
    shipSymbol: "S-1",
    systemSymbol: "X1-A",
    miningScore: 12.4,
    contractScore: null,
    scoutScore: null,
    candidates: [{ waypoint: "X1-A-B1", score: 12.4 }],
    ...over,
  },
});
const logLines = () => [...document.querySelectorAll<HTMLElement>(".lcars-event-feed__row")];
const firstLine = (): HTMLElement => {
  const line = logLines()[0];
  if (!line) throw new Error("no log line");
  return line;
};
const SECONDS = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

describe("Log tab in words", () => {
  // Newest first, as the API sends them: 50 events five seconds apart.
  const fifty = Array.from({ length: 50 }, (_, i) =>
    decision(String(100 - i), new Date(Date.parse("2026-12-10T10:04:05Z") - i * 5000).toISOString()),
  );

  it("collapses 50 identical consecutive assignment events into one line with the count and the first and last time", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue(fifty);
    mount("log");
    await screen.findByText("Planner shadow assignment");
    expect(logLines()).toHaveLength(1);
    const line = firstLine();
    expect(line.textContent).toContain("×50");
    expect(line.textContent).toContain(SECONDS("2026-12-10T10:00:00Z"));
    expect(line.textContent).toContain(SECONDS("2026-12-10T10:04:05Z"));
    expect(line.textContent).toContain("S-1 · Mining · score 12");
  });

  it("shows no key=value blob and no JSON before a click", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue([
      ...fifty.slice(0, 2),
      { id: "1", type: "knob_changed", occurredAt: "2026-12-10T09:00:00Z", detail: { name: "a.b", value: 3, tags: ["x", "y"], nested: { k: 1 } } },
    ]);
    mount("log");
    await screen.findByText("Knob changed");
    const text = document.querySelector(".lcars-event-feed")?.textContent ?? "";
    expect(text).not.toMatch(/\w+=\S/);
    expect(text).not.toMatch(/[{}[\]"]/);
    expect(document.querySelector("pre")).toBeNull();
  });

  it("breaks a run at a different event in between: three lines", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue([
      decision("3", "2026-12-10T10:00:10Z"),
      event("2", "knob_changed", "2026-12-10T10:00:05Z"),
      decision("1", "2026-12-10T10:00:00Z"),
    ]);
    mount("log");
    await screen.findByText("Knob changed");
    expect(logLines()).toHaveLength(3);
    expect(document.body.textContent).not.toContain("×");
  });

  it("collapses only on an equal summary: a score that rounds the same joins, another ship or kind does not", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue([
      decision("4", "2026-12-10T10:00:20Z", { miningScore: 12.2 }),
      decision("3", "2026-12-10T10:00:15Z", { miningScore: 12.4 }),
      decision("2", "2026-12-10T10:00:10Z", { shipSymbol: "S-2" }),
      decision("1", "2026-12-10T10:00:05Z", { chosenKind: "none", miningScore: null }),
    ]);
    mount("log");
    await screen.findAllByText("Planner shadow assignment");
    expect(logLines().map((l) => l.textContent)).toEqual([
      expect.stringContaining("S-1 · Mining · score 12"),
      expect.stringContaining("S-2 · Mining · score 12"),
      expect.stringContaining("S-1 · No target"),
    ]);
    expect(logLines()[0]?.textContent).toContain("×2");
    expect(logLines()[1]?.textContent).not.toContain("×");
  });

  it("words the assignment of each kind: ship and score from the layout it was written in", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue([
      decision("3", "2026-12-10T10:00:12Z", { chosenKind: "scout", shipSymbol: undefined, scoutScore: 40.6, scoutWaypoint: "X1-A-M5", miningDetail: { shipSymbol: "S-3" } }, "planner_assignment"),
      decision("2", "2026-12-10T10:00:08Z", { chosenKind: "contract", shipSymbol: undefined, contractScore: 99.5, miningDetail: { shipSymbol: "S-2" } }, "planner_assignment"),
      decision("1", "2026-12-10T10:00:04Z", {}, "planner_assignment"),
    ]);
    mount("log");
    await screen.findAllByText("Planner assignment");
    expect(logLines().map((l) => l.querySelector(".lcars-event-feed__summary")?.textContent)).toEqual([
      "S-3 · Scout · X1-A-M5",
      "S-2 · Contract · score 100",
      "S-1 · Mining · score 12",
    ]);
  });

  it("shows the first three key: value pairs of any other type, each value cut at 40 characters", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue([
      { id: "1", type: "knob_changed", occurredAt: "2026-12-10T09:00:00Z", detail: { name: "a.b", value: 3, note: "x".repeat(60), fourth: 4 } },
    ]);
    mount("log");
    await screen.findByText("Knob changed");
    expect(document.querySelector(".lcars-event-feed__summary")?.textContent).toBe(`name: a.b, value: 3, note: ${"x".repeat(40)}…`);
  });

  it("opens the full detail pretty printed on a click, the newest event's detail for a collapsed line", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue(fifty);
    mount("log");
    await screen.findByText("Planner shadow assignment");
    expect(document.querySelector("pre")).toBeNull();
    const toggle = within(firstLine()).getByRole("button");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector("pre")?.textContent).toBe(JSON.stringify(fifty[0]?.detail, null, 2));
    fireEvent.click(toggle);
    expect(document.querySelector("pre")).toBeNull();
  });

  it("shows the raw type as the head of the opened line, and not on the collapsed one", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue(fifty);
    mount("log");
    await screen.findByText("Planner shadow assignment");
    expect(screen.queryByText("planner_shadow_assignment")).toBeNull();
    fireEvent.click(within(firstLine()).getByRole("button"));
    expect(firstLine().querySelector(".lcars-disclosure__heading")?.textContent).toBe("planner_shadow_assignment");
  });

  it("keeps an opened line open when the next read brings one more equal event", async () => {
    const getEvents = vi.spyOn(automationService, "getEvents").mockResolvedValue(fifty);
    const client = mount("log");
    await screen.findByText("Planner shadow assignment");
    fireEvent.click(within(firstLine()).getByRole("button"));
    getEvents.mockResolvedValue([decision("101", "2026-12-10T10:04:10Z"), ...fifty]);
    await client.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    await vi.waitFor(() => { expect(logLines()[0]?.textContent).toContain("×51"); });
    expect(logLines()).toHaveLength(1);
    expect(document.querySelector("pre")).not.toBeNull();
  });

  it("filters before it groups: with another type out of the way the equal events are consecutive", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue([
      decision("3", "2026-12-10T10:00:10Z"),
      event("2", "mining_extract", "2026-12-10T10:00:05Z"),
      decision("1", "2026-12-10T10:00:00Z"),
    ]);
    mount("log");
    fireEvent.click(await screen.findByRole("button", { name: /^Planner/ }));
    expect(logLines()).toHaveLength(1);
    expect(logLines()[0]?.textContent).toContain("×2");
  });
});

describe("Status tab problems in words", () => {
  const stalled = { reasons: ["no_earnings"], status: "armed", windowMinutes: 60, lastEarnedAt: null };

  it("gives each problem a title and one sentence, and hides the detail behind a click", async () => {
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue({
      anomalies: [anomaly("a", { detail: stalled, deliveryAttempts: 0 })],
      events: [],
    });
    mount("status");
    await screen.findByRole("region", { name: "Problem" });
    const picked = card("Problem");
    expect(within(picked).getByRole("heading").textContent).toBe("Earnings stalled");
    expect(within(picked).getByText("Nothing sold in the last 60 min")).toBeTruthy();
    expect(within(picked).getByText("Not delivered to the supervisor yet")).toBeTruthy();
    expect(picked.textContent).not.toMatch(/\w+=\S/);
    expect(picked.textContent).not.toContain("Pending");
    expect(picked.querySelector("pre")).toBeNull();
    fireEvent.click(within(picked).getByRole("button", { name: "Details: Earnings stalled" }));
    expect(picked.querySelector("pre")?.textContent).toBe(JSON.stringify(stalled, null, 2));
  });

  it("falls back to the type with spaces and no sentence for a type it does not know", async () => {
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue({
      anomalies: [anomaly("a", { type: "brand_new_thing", detail: { foo: 1 } })],
      events: [],
    });
    mount("status");
    await screen.findByRole("region", { name: "Problem" });
    const picked = card("Problem");
    expect(within(picked).getByRole("heading").textContent).toBe("Brand new thing");
    expect(picked.textContent).not.toContain("foo");
  });
});

describe("Log tab, an opened line over a sliding window", () => {
  // The log's 200 rows, newest first, five seconds apart: a shadow flood is one run from top to bottom.
  const window200 = (newest: number) =>
    Array.from({ length: 200 }, (_, i) => decision(String(newest - i), new Date((newest - i) * 5000).toISOString()));

  it("stays open and keeps its count when the next read has new equal events on top and the oldest gone", async () => {
    const getEvents = vi.spyOn(automationService, "getEvents").mockResolvedValue(window200(1000));
    const client = mount("log");
    await screen.findByText("Planner shadow assignment");
    fireEvent.click(within(firstLine()).getByRole("button"));
    expect(document.querySelector("pre")).not.toBeNull();
    getEvents.mockResolvedValue(window200(1003));
    await client.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    // The new window is on screen once its newest time is.
    await vi.waitFor(() => { expect(firstLine().textContent).toContain(SECONDS(new Date(1003 * 5000).toISOString())); });
    expect(firstLine().textContent).toContain("×200");
    expect(logLines()).toHaveLength(1);
    expect(document.querySelector("pre")).not.toBeNull();
  });

  it("stays open after 200 newer events pushed the opened event out of the window, and closes on a click", async () => {
    const getEvents = vi.spyOn(automationService, "getEvents").mockResolvedValue(window200(1000));
    const client = mount("log");
    await screen.findByText("Planner shadow assignment");
    fireEvent.click(within(firstLine()).getByRole("button"));
    getEvents.mockResolvedValue(window200(1200));
    await client.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    await vi.waitFor(() => { expect(firstLine().textContent).toContain(SECONDS(new Date(1200 * 5000).toISOString())); });
    expect(logLines()).toHaveLength(1);
    expect(document.querySelector("pre")).not.toBeNull();
    fireEvent.click(within(firstLine()).getByRole("button"));
    expect(document.querySelector("pre")).toBeNull();
  });
});

describe("Log tab, scout assignments", () => {
  it("collapses a run of scout decisions whose score grows with the clock (it is not in the summary)", async () => {
    // The scout score is credits per hour of a staleness that grows every second the market goes unread.
    const drifting = Array.from({ length: 50 }, (_, i) =>
      decision(String(100 - i), new Date(Date.parse("2026-12-10T10:04:05Z") - i * 5000).toISOString(), {
        chosenKind: "scout",
        shipSymbol: undefined,
        scoutScore: 40 + (49 - i) * 0.9,
        scoutWaypoint: "X1-A-M5",
        miningDetail: { shipSymbol: "S-3" },
      }),
    );
    vi.spyOn(automationService, "getEvents").mockResolvedValue(drifting);
    mount("log");
    await screen.findByText("Planner shadow assignment");
    expect(logLines()).toHaveLength(1);
    expect(firstLine().textContent).toContain("×50");
    expect(firstLine().textContent).toContain("S-3 · Scout · X1-A-M5");
  });
});

describe("Status tab problems say where", () => {
  it("names the ship with its place, the market, or the whole fleet, so two cards of one type read differently", async () => {
    vi.spyOn(agentService, "getShips").mockResolvedValue([ship("FIX-2")]);
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue({
      anomalies: [
        anomaly("a", { type: "ship_idle", detail: { shipSymbol: "FIX-2", idleMinutes: 30, thresholdMinutes: 20 }, detectedAt: "2026-12-10T10:03:00Z" }),
        anomaly("b", { type: "ship_idle", detail: { shipSymbol: "FIX-9", idleMinutes: 30, thresholdMinutes: 20 }, detectedAt: "2026-12-10T10:02:00Z" }),
        anomaly("c", { type: "market_stale", detail: { market: "X1-A-M5", staleMinutes: 90 }, detectedAt: "2026-12-10T10:01:00Z" }),
        anomaly("d", { type: "earnings_stalled", detail: {}, detectedAt: "2026-12-10T10:00:00Z" }),
      ],
      events: [],
    });
    mount("status");
    // The place of FIX-2 needs the ships read; before it answers the card names the ship alone.
    await vi.waitFor(() => { expect(list().getByText("FIX-2 · X1-A-A1")).toBeTruthy(); });
    expect(list().getByText("FIX-9")).toBeTruthy();
    expect(list().getByText("X1-A-M5")).toBeTruthy();
    expect(list().getByText("Whole fleet")).toBeTruthy();
    expect(agentService.getShips).toHaveBeenCalledTimes(1);
  });
});

describe("Status tab layout", () => {
  it("reads the top line, then the problems, then the ships", async () => {
    mount("status");
    await screen.findByText("No open problems");
    const parts = [screen.getByText("Credits per hour", { selector: "span" }), screen.getByText("Problems"), screen.getByRole("heading", { name: "Plan by ship" })];
    const follows = (earlier: HTMLElement, later: HTMLElement) => (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const [top, problems, ships] = parts;
    expect(top && problems && follows(top, problems)).toBe(true);
    expect(problems && ships && follows(problems, ships)).toBe(true);
  });
});

describe("Status tab acknowledge (meta#514)", () => {
  const mark = { actor: "user_1", at: "2026-12-10T10:05:00Z" };
  const later = "2026-12-10T10:01:00Z";
  const digestOf = (anomalies: Anomaly[]) => ({ anomalies, events: [] });
  const operator = signedIn(["fleet:control"]);
  const acknowledge = () => within(card("Problem")).getByRole<HTMLButtonElement>("button", { name: "Acknowledge" });
  const stale = () => anomaly("b", { type: "market_stale", detail: { market: "X1-A-M5", staleMinutes: 90 } });

  it("sends one call, holds a second press, and changes the count only once the digest was read again", async () => {
    const read = vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digestOf([anomaly("a", { detectedAt: later }), stale()]));
    let answer: () => void = () => undefined;
    const send = vi.spyOn(automationService, "acknowledgeAnomaly").mockImplementation(
      () => new Promise((resolve) => { answer = () => { resolve({ dedupeKey: "a", acknowledgement: mark }); }; }),
    );
    mount("status", operator);
    await screen.findByText("2 open");
    fireEvent.click(acknowledge());
    fireEvent.click(acknowledge());
    await waitFor(() => { expect(acknowledge().disabled).toBe(true); });
    expect(send.mock.calls).toEqual([["a", "t"]]);
    expect(screen.getByText("2 open")).toBeTruthy();
    read.mockResolvedValue(digestOf([anomaly("a", { detectedAt: later, acknowledgement: mark }), stale()]));
    answer();
    await screen.findByText("1 open");
    expect(list().queryByText("Earnings stalled")).toBeNull();
    // The card stays on the pressed problem, not on the next one.
    expect(within(card("Problem")).getByRole("heading").textContent).toBe("Earnings stalled");
    expect(card("Problem").textContent).toContain("Acknowledged by Operator");
    expect(within(card("Problem")).getByRole("button", { name: "Open again" })).toBeTruthy();
  });

  it("says a failed press and leaves the problem open", async () => {
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digestOf([anomaly("a")]));
    vi.spyOn(automationService, "acknowledgeAnomaly").mockRejectedValue(new ApiError(500, "store is down"));
    mount("status", operator);
    await screen.findByText("1 open");
    fireEvent.click(acknowledge());
    await screen.findByText(/store is down/);
    expect(screen.getByText("1 open")).toBeTruthy();
    await waitFor(() => { expect(acknowledge().disabled).toBe(false); });
  });

  it("lists the acknowledged ones under a closed line that stays as it was over a re-read, and takes one back", async () => {
    const read = vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digestOf([anomaly("a", { acknowledgement: mark })]));
    const back = vi.spyOn(automationService, "unacknowledgeAnomaly").mockResolvedValue({ dedupeKey: "a", acknowledgement: null });
    const client = mount("status", operator);
    await screen.findByText("None open · 1 acknowledged");
    expect(screen.queryByText("No open problems")).toBeNull();
    expect(screen.queryByRole("region", { name: "Problem" })).toBeNull();
    const line = () => list().getByRole("button", { name: "Acknowledged · 1" });
    expect(line().getAttribute("aria-expanded")).toBe("false");
    expect(list().queryByText("Earnings stalled")).toBeNull();
    fireEvent.click(line());
    await client.invalidateQueries({ queryKey: queryKeys.anomaliesDigest() });
    expect(line().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(rowOf("Earnings stalled"));
    read.mockResolvedValue(digestOf([anomaly("a")]));
    fireEvent.click(within(card("Problem")).getByRole("button", { name: "Open again" }));
    await screen.findByText("1 open");
    expect(back.mock.calls).toEqual([["a", "t"]]);
    expect(list().queryByRole("button", { name: /^Acknowledged/ })).toBeNull();
    expect(acknowledge()).toBeTruthy();
  });

  it("says that a picked problem is gone instead of showing another one", async () => {
    const read = vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digestOf([anomaly("a", { detectedAt: later }), stale()]));
    const client = mount("status", operator);
    await screen.findByText("2 open");
    read.mockResolvedValue(digestOf([stale()]));
    await client.invalidateQueries({ queryKey: queryKeys.anomaliesDigest() });
    await screen.findByText("1 open");
    expect(card("Problem").textContent).toBe("This problem is no longer in the digest.");
  });

  it.each([
    ["a visitor", signedOut, LOG_IN_REASON],
    ["an account without fleet:control", signedIn([]), NO_CONTROL_SCOPE_REASON],
  ])("shows %s the state and a disabled button with its reason", async (_, who, reason) => {
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(
      digestOf([anomaly("a", { detectedAt: later }), anomaly("z", { type: "error_rate", acknowledgement: { actor: null, at: "" } })]),
    );
    mount("status", who);
    await screen.findByText("1 open");
    expect([acknowledge().disabled, acknowledge().title]).toEqual([true, reason]);
    fireEvent.click(list().getByRole("button", { name: "Acknowledged · 1" }));
    fireEvent.click(rowOf("Error rate"));
    expect(card("Problem").textContent).toContain("Acknowledged by an unknown account · time not known");
    const again = within(card("Problem")).getByRole<HTMLButtonElement>("button", { name: "Open again" });
    expect([again.disabled, again.title]).toEqual([true, reason]);
  });
});
