import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type RoutesEarnings, type Ship } from "../../api/agentService";
import { automationService, type Routine, type ShipTask } from "../../api/automationService";
import { queryKeys } from "../../hooks/queryKeys";
import { parseHash, useRoute, menuSectionOf } from "../../routing/route";
import { routeEarnings, routeRow } from "../../testing/earnings";
import { ROUTINES } from "../../testing/routines";
import { formatNumber } from "../../utils/formatNumber";
import { AutopilotSection } from "./AutopilotSection";

const operator: Operator = { isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("t"), can: () => true };

const ship = (symbol: string) =>
  ({
    symbol,
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-C44", status: "IN_ORBIT", route: { destination: { symbol: "X1-A-C44" } } },
    fuel: { current: 1, capacity: 1 },
    cargo: { units: 12, capacity: 15 },
    cooldown: { expiration: "" },
  }) as unknown as Ship;

const task = (shipSymbol: string, phase: string, more: object = {}) =>
  ({ shipSymbol, taskKind: "mining", phase, asteroidWaypoint: "X1-A-C44", contractId: null, marketWaypoint: null, destinationWaypoint: null, manual: false, failureCount: 0, unrelatedFailureCount: 0, confirmedCycle: "none", ...more }) as unknown as ShipTask;

const earnings = (): RoutesEarnings =>
  routeEarnings([routeRow({ kind: "mining", from: "a", to: "b" }, 12_000), routeRow({ row: "not-named", kind: "mining" }, 900), routeRow({ kind: "scout", from: "a" }, -300)]);

let rows: ShipTask[] | null;
let calls: string[];
let client: QueryClient;

beforeEach(() => {
  rows = [
    task("S-8", "EXTRACT"),
    task("S-17", "EXTRACT", { failureCount: 3 }),
    task("S-1", "EXTRACT", { manual: true }),
    task("S-4", "SELL", { asteroidWaypoint: null }),
  ];
  calls = [];
  const spy = <T,>(name: string, value: () => T) => () => { calls.push(name); return Promise.resolve(value()); };
  vi.spyOn(automationService, "getRoutines").mockImplementation(spy("routines", () => ROUTINES));
  vi.spyOn(automationService, "getShipTasks").mockImplementation(spy("tasks", () => rows));
  vi.spyOn(automationService, "getStatus").mockImplementation(spy("status", () => ({ status: "armed" as const, mode: "live" as const })));
  vi.spyOn(agentService, "getRouteEarnings").mockImplementation(spy("earnings", earnings));
  vi.spyOn(agentService, "getShips").mockImplementation(spy("ships", () => ["S-1", "S-4", "S-8", "S-17"].map(ship)));
  window.location.hash = "#/autopilot/routines";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settle = async () => { for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 20))); };
function Section() {
  const route = useRoute();
  return route.kind === "autopilot" ? <AutopilotSection tab={route.tab} routine={route.routine} /> : null;
}
async function open() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <AlertContext.Provider value={{ alerts: [], pushAlert: () => 1, dismiss: () => undefined }}>
        <OperatorContext.Provider value={operator}><Section /></OperatorContext.Provider>
      </AlertContext.Provider>
    </QueryClientProvider>,
  );
  await settle();
}

const list = () => within(screen.getByRole("list", { name: "Routines" }));
const listRow = (name: string) => list().getByRole("button", { name: new RegExp(`^${name}`, "i") });
const flow = () => screen.getByRole("group", { name: "Routine" });
const stepOf = (phase: string) => {
  const step = flow().querySelector<HTMLElement>(`[data-step="${phase}"]`);
  if (!step) throw new Error(`no step ${phase}`);
  return step;
};
const blocks = (phase: string) => [...stepOf(phase).querySelectorAll<HTMLElement>(".lcars-routines__ship")].map((b) => [b.textContent, b.classList.contains("is-failing")]);
const stepCard = () => within(screen.getByRole("region", { name: "Step" }));

describe("Autopilot › Routines (meta#630)", () => {
  it("lists the routines of the read with ships, steps and the net over 6 h, the first picked", async () => {
    await open();
    expect(list().getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
    expect(listRow("Mining").textContent).toContain("Survey and extract until the hold is full");
    expect(listRow("Mining").textContent).toContain("2 ships · 5 steps");
    expect(listRow("Mining").textContent).toContain(`+${formatNumber(12_900)} cr`);
    expect(listRow("Contract").textContent).toContain("0 ships · 7 steps");
    expect(listRow("Contract").textContent).toContain("0 cr");
    expect(listRow("Scout").textContent).toContain(`−${formatNumber(300)} cr`);
    expect(agentService.getRouteEarnings).toHaveBeenCalledWith("6h");
  });

  it.each([["Mining", 5, 2], ["Contract", 7, 2], ["Scout", 2, 0]])("draws %s with %i steps and %i loops", async (name, steps, loops) => {
    await open();
    fireEvent.click(listRow(name));
    expect(flow().querySelectorAll("[data-step]")).toHaveLength(steps);
    expect(flow().querySelectorAll("[data-loop]")).toHaveLength(loops);
    expect(flow().textContent).toContain("End of the cycle: the ship goes back to the planner");
  });

  it("names the ship's words in general, with the stored name small", async () => {
    await open();
    expect(stepOf("TRAVEL_TO_ASTEROID").textContent).toContain("Fly to the assigned fieldTRAVEL_TO_ASTEROID · goTo · assignedField");
  });

  it("stands a block on the step of each ship's phase, red when failing, and moves it with the read", async () => {
    await open();
    expect(blocks("EXTRACT")).toEqual([["8", false], ["17", true]]);
    expect(blocks("SELL")).toEqual([]);
    rows = [task("S-8", "SELL")];
    await act(() => client.invalidateQueries({ queryKey: queryKeys.shipTasks() }));
    await settle();
    expect(blocks("SELL")).toEqual([["8", false]]);
    expect(blocks("EXTRACT")).toEqual([]);
  });

  it("the card of a step lists exactly the ships on it, each with a link to the ship", async () => {
    await open();
    expect(stepCard().getByText("No ship is on this step.")).toBeTruthy();
    fireEvent.click(within(stepOf("EXTRACT")).getByRole("button"));
    expect(stepCard().getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent)).toEqual(["S-8", "S-17"]);
    expect(stepCard().getByText(/Failed 3× in a row/)).toBeTruthy();
    expect(stepCard().getAllByRole("link", { name: /Open ship/ })[0]?.getAttribute("href")).toBe("#/ship/S-8");
    expect(screen.getByRole("region", { name: "Step" }).textContent).toMatch(/Goes to orbit.*ActionExtract.*Place—.*Phase nameEXTRACT/);
  });

  it("says on a ship's line what is true after an Abort, and both reasons of a mixed failure", async () => {
    vi.spyOn(automationService, "getStatus").mockResolvedValue({ status: "aborted", mode: null } as never);
    rows = [task("S-8", "EXTRACT", { confirmedCycle: "interrupted", failureCount: 1, unrelatedFailureCount: 5 })];
    await open();
    fireEvent.click(within(stepOf("EXTRACT")).getByRole("button"));
    const said = screen.getByRole("region", { name: "Step" }).textContent;
    expect(said).toContain("Stopped: the autopilot is aborted and nothing is sent; arming Live resumes it");
    expect(said).toContain("the action was refused or went wrong, and a service could not be reached");
    expect(said).not.toMatch(/in Shadow|confirmed again/);
  });

  it("shows a routine the interface has no words for: its name, no sentence, the names as they are", async () => {
    const construction: Routine = { kind: "construction", steps: [{ name: "HAUL", action: "haulBeams", place: "site", then: "end" }] };
    vi.spyOn(automationService, "getRoutines").mockResolvedValue([...ROUTINES, construction]);
    await open();
    expect(list().getAllByRole("button")).toHaveLength(4);
    fireEvent.click(listRow("construction"));
    expect(stepOf("HAUL").textContent).toContain("haulBeams · site");
  });

  it("opens on the routine the hash names", async () => {
    window.location.hash = "#/autopilot/routines/scout";
    await open();
    expect(listRow("Scout").getAttribute("aria-pressed")).toBe("true");
  });

  it.each([
    ["an unanswered routines read", () => vi.spyOn(automationService, "getRoutines").mockRejectedValue(new Error("boom")), "boom"],
    ["a service without the read", () => vi.spyOn(automationService, "getRoutines").mockResolvedValue(null), "The service has no routines read"],
    ["no routine at all", () => vi.spyOn(automationService, "getRoutines").mockResolvedValue([]), "The service reports no routine"],
  ])("says so in words for %s", async (_name, arrange, words) => {
    arrange();
    await open();
    expect(screen.getByText(new RegExp(words))).toBeTruthy();
  });

  it("says a deployment without a fleet scheduler", async () => {
    rows = null;
    await open();
    expect(screen.getByText(/no fleet scheduler/)).toBeTruthy();
    expect(listRow("Mining").textContent).toContain("— ships");
  });

  it.each([
    ["the window is not covered", { covered: false }],
    ["nothing is counted yet", { countsSince: null }],
  ])("gives a dash for the money while %s", async (_name, over) => {
    vi.spyOn(agentService, "getRouteEarnings").mockResolvedValue(routeEarnings([], over));
    await open();
    expect(listRow("Mining").querySelector(".lcars-routines__numbers b")?.textContent).toBe("—");
  });

  it("counts no ship while the task read is not answered", async () => {
    vi.spyOn(automationService, "getShipTasks").mockRejectedValue(new Error("down"));
    await open();
    expect(screen.getByText(/the task read has not answered/)).toBeTruthy();
    expect(listRow("Mining").textContent).toContain("— ships");
  });

  it("says when no ship is on the routine", async () => {
    await open();
    fireEvent.click(listRow("Scout"));
    expect(screen.getByText("No ship is on this routine.")).toBeTruthy();
  });

  it("is a history entry under Autopilot", () => {
    expect(parseHash("#/autopilot/routines")).toEqual({ kind: "autopilot", tab: "routines" });
    expect(menuSectionOf(parseHash("#/autopilot/routines/mining"))).toBe("autopilot");
    window.location.hash = "#/autopilot/status";
  });

  it("makes its reads once on open, and no other tab makes them", async () => {
    await open();
    expect([...new Set(calls)].sort()).toEqual(["earnings", "routines", "ships", "status", "tasks"]);
    expect(calls.filter((c) => c === "routines")).toHaveLength(1);
    cleanup();
    calls = [];
    vi.spyOn(automationService, "getEvents").mockResolvedValue([]);
    window.location.hash = "#/autopilot/log";
    await open();
    expect(calls).toEqual([]);
  });
});
