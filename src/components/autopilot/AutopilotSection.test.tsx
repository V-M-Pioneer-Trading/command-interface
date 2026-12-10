import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import {
  NO_ADVISE_SCOPE_REASON,
  OperatorContext,
  SIGNED_OUT_ADVISE_REASON,
  type Operator,
} from "../../context/OperatorContext";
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
const anomaly = (dedupeKey: string, over: Partial<Anomaly> = {}): Anomaly => ({
  id: `${dedupeKey}-${String(Math.random())}`,
  type: "earnings_stalled",
  dedupeKey,
  detectedAt: "2026-12-10T10:00:00Z",
  detail: { minutes: 60 },
  deliveredAt: null,
  deliveryAttempts: 2,
  ...over,
});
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

// The tab formats with the reader's locale, so the expectations do too.
const n = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 2 });

beforeEach(() => {
  vi.spyOn(automationService, "getMetricsContext").mockResolvedValue({ rollups: [], events: [] });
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
      ["Model", "false"],
      ["Log", "true"],
    ]);
    await screen.findByText("No events yet");
    expect(automationService.getEvents).toHaveBeenCalledWith(200);
    expect(automationService.getMetricsContext).not.toHaveBeenCalled();
    expect(automationService.getKnobs).not.toHaveBeenCalled();
    expect(automationService.getPlannerModel).not.toHaveBeenCalled();
  });

  it("a tab click sets the hash, so it is a history entry", () => {
    mount("status");
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    expect(window.location.hash).toBe("#/autopilot/model");
  });

  it("a click on the chosen tab does nothing", () => {
    window.location.hash = "#/autopilot/status";
    mount("status");
    fireEvent.click(screen.getByRole("button", { name: "Status" }));
    expect(window.location.hash).toBe("#/autopilot/status");
  });
});

describe("AutopilotSection Replan now", () => {
  it.each(["status", "knobs", "model", "log"] as const)("is beside the tabs on %s", (tab) => {
    mount(tab);
    expect(screen.getByRole("button", { name: "Replan now" })).toBeTruthy();
  });

  it("is disabled with the sign-in reason when signed out", () => {
    mount("status", signedOut);
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Replan now" });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(SIGNED_OUT_ADVISE_REASON);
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
    expect((await screen.findByRole("status")).textContent).toBe("Replan requested");
    expect(replan).toHaveBeenCalledTimes(1);
    expect(replan).toHaveBeenCalledWith("t");
  });

  it("stops saying it was requested after a few seconds", async () => {
    vi.spyOn(automationService, "replan").mockResolvedValue({ requested: true });
    // Real time keeps running, so the query client and testing-library still settle; the 5 s are skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mount("status");
      fireEvent.click(screen.getByRole("button", { name: "Replan now" }));
      await screen.findByRole("status");
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.waitFor(() => { expect(screen.queryByRole("status")).toBeNull(); });
    } finally {
      vi.useRealTimers();
    }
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
    const [b, a] = problems;
    expect(b?.textContent).toContain("ship_idle");
    expect(b?.textContent).toContain("fired 1×");
    expect(b?.textContent).toContain("Delivered");
    expect(a?.textContent).toContain("fired 4×");
    // The newest row of the group says it is still pending, whatever the older ones say.
    expect(a?.textContent).toContain("Pending (2 attempts)");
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

  it("asks the chart's read for 20 rollups, and says so when metrics are not configured", async () => {
    vi.spyOn(automationService, "getMetricsContext").mockResolvedValue(null);
    mount("status");
    expect(await screen.findByText(/Metrics rollups aren't configured/)).toBeTruthy();
    expect(automationService.getMetricsContext).toHaveBeenCalledWith({ rollupLimit: 20 });
  });

  it("shows the plan by ship: link, task, phase and target; 'No task' only for a 404, 'Task unknown' for a read that failed", async () => {
    vi.spyOn(agentService, "getShips").mockResolvedValue([ship("S-10"), ship("S-2"), ship("S-3"), ship("S-4")]);
    const tasks: Record<string, ShipTask | null | "fail"> = {
      "S-2": task("mining", "TRAVEL_TO_ASTEROID", "X1-A-B7"),
      "S-3": task("scout", "WAIT", null),
      "S-4": null,
      "S-10": "fail",
    };
    vi.spyOn(automationService, "getShipTask").mockImplementation((symbol) => {
      const t = tasks[symbol];
      return t === "fail" || t === undefined ? Promise.reject(new ApiError(500, "boom")) : Promise.resolve(t);
    });
    mount("status");
    await vi.waitFor(() => { expect(screen.getAllByRole("row")).toHaveLength(5); });
    await vi.waitFor(() => { expect(screen.queryAllByText("Task unknown")).toHaveLength(1); });
    const rows = screen.getAllByRole("row").slice(1).map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent));
    expect(rows).toEqual([
      ["S-2", "Mining", "travel to asteroid", "X1-A-B7"],
      ["S-3", "Scout", "wait", "No target yet"],
      ["S-4", "No task", "—", "—"],
      ["S-10", "Task unknown", "—", "—"],
    ]);
    expect(screen.getByRole("link", { name: "S-2" }).getAttribute("href")).toBe("#/ship/S-2");
  });

  it("never says 'No task' while the task reads have not answered", async () => {
    vi.spyOn(agentService, "getShips").mockResolvedValue([ship("S-1")]);
    vi.spyOn(automationService, "getShipTask").mockReturnValue(new Promise(() => undefined));
    mount("status");
    await vi.waitFor(() => { expect(screen.getAllByRole("row")).toHaveLength(2); });
    expect(screen.getByText("Task unknown")).toBeTruthy();
    expect(screen.queryByText("No task")).toBeNull();
  });

  it("says to sign in when signed out, and asks for no ships", async () => {
    mount("status", signedOut);
    expect(await screen.findByText("Sign in to see the fleet.")).toBeTruthy();
    expect(agentService.getShips).not.toHaveBeenCalled();
  });
});

describe("Knobs tab in the section", () => {
  it("shows the knobs and takes the class switch", async () => {
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob("fuel.creditsPerUnitDistancePrior", 5)]);
    mount("knobs");
    expect(await screen.findByRole("group", { name: "Knob class" })).toBeTruthy();
  });
});

describe("Model tab", () => {
  it("shows the four beliefs, measured or assumed, with their samples and the 'n / 4 measured' headline", async () => {
    vi.spyOn(automationService, "getPlannerModel").mockResolvedValue(
      model({ speed: "measured", flightSampleCount: 12, refuelSampleCount: 3 }),
    );
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob("travel.speedUnitsPerHourPrior", 30)]);
    mount("model");
    expect((await screen.findByText("1 / 4")).parentElement?.textContent).toContain("the other 3 are assumptions");
    const rows = screen.getAllByRole("row").slice(1, 5).map((r) => [...r.children].map((c) => c.textContent));
    expect(rows).toEqual([
      ["Credits one mining cycle earns", `${n(5000)} cr`, "Assumed", "0 cycles", "—"],
      ["Ship speed", "30 units/h", "Measured", "12 flights", "travel.speedUnitsPerHourPrior"],
      ["Fixed time per cycle besides travel", `${n(0.3)} h`, "Assumed", "0 cycles", "—"],
      ["Fuel cost per unit of distance", "5 cr", "Assumed", "3 refuels", "—"],
    ]);
  });

  it("links the prior knob to the Knobs tab, only when the knob read has it", async () => {
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob("travel.speedUnitsPerHourPrior", 30)]);
    mount("model");
    const link = await screen.findByRole("link", { name: "travel.speedUnitsPerHourPrior" });
    expect(link.getAttribute("href")).toBe("#/autopilot/knobs");
    expect(screen.queryByRole("link", { name: "mine.creditsPerCyclePrior" })).toBeNull();
  });

  it("lists credits per cycle by field, 'own average' only for a field with its own measurement", async () => {
    vi.spyOn(automationService, "getPlannerModel").mockResolvedValue(
      model({ waypointsWithOwnAverage: ["X1-A-B2"] }, { "X1-A-B10": 4200, "X1-A-B2": 11800 }),
    );
    mount("model");
    await screen.findByText(`1 of 2 fields measured · fleet average ${n(5000)} cr`);
    const fields = screen.getAllByRole("table")[1];
    if (!fields) throw new Error("no fields table");
    const rows = within(fields).getAllByRole("row").slice(1).map((r) => [...r.children].map((c) => c.textContent));
    expect(rows).toEqual([
      ["X1-A-B2", `${n(11800)} cr`, "own average"],
      ["X1-A-B10", `${n(4200)} cr`, "fleet average"],
    ]);
  });

  it("quotes the half-life from the knob", async () => {
    vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob("observation.halfLifeHours", 6)]);
    mount("model");
    expect(await screen.findByText("Old observations fade: one that is 6 h old counts half as much as a fresh one.")).toBeTruthy();
  });

  it("leaves the half-life sentence out when the knob read does not have the knob", async () => {
    mount("model");
    await screen.findByText(/Edit the assumptions in Knobs/);
    await vi.waitFor(() => { expect(automationService.getKnobs).toHaveBeenCalled(); });
    expect(screen.queryByText(/Old observations fade/)).toBeNull();
  });

  it("shows the error of a failed model read", async () => {
    vi.spyOn(automationService, "getPlannerModel").mockRejectedValue(new ApiError(500, "model down"));
    mount("model");
    expect(await screen.findByText("model down")).toBeTruthy();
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
    await screen.findAllByText("planner_assignment");
    const types = [...document.querySelectorAll(".lcars-event-feed__type")].map((e) => e.textContent);
    expect(types).toEqual(["planner_assignment", "knob_changed", "planner_assignment"]);
  });

  it("filters by type: All plus each distinct type, client side", async () => {
    vi.spyOn(automationService, "getEvents").mockResolvedValue(events);
    mount("log");
    const filter = await screen.findByRole("group", { name: "Event type" });
    expect(within(filter).getAllByRole("button").map((b) => b.textContent)).toEqual(["All", "knob_changed", "planner_assignment"]);
    fireEvent.click(within(filter).getByRole("button", { name: "knob_changed" }));
    expect([...document.querySelectorAll(".lcars-event-feed__type")].map((e) => e.textContent)).toEqual(["knob_changed"]);
    expect(automationService.getEvents).toHaveBeenCalledTimes(1);
  });

  it("shows All when the chosen type no longer occurs", async () => {
    const getEvents = vi.spyOn(automationService, "getEvents").mockResolvedValue(events);
    const client = mount("log");
    fireEvent.click(await screen.findByRole("button", { name: "knob_changed" }));
    // The poll brings a log without that type: the filter shows All, and the feed is the whole log again.
    getEvents.mockResolvedValue([event("9", "planner_assignment")]);
    await client.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    await vi.waitFor(() => { expect(screen.queryByRole("button", { name: "knob_changed" })).toBeNull(); });
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    expect([...document.querySelectorAll(".lcars-event-feed__type")].map((e) => e.textContent)).toEqual(["planner_assignment"]);
    // The choice is the operator's: it applies again when the type returns.
    getEvents.mockResolvedValue(events);
    await client.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    await vi.waitFor(() => { expect(screen.getByRole("button", { name: "knob_changed" }).getAttribute("aria-pressed")).toBe("true"); });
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
