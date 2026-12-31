import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { AlertContext } from "../../../context/AlertContext";
import { OperatorContext, type Operator } from "../../../context/OperatorContext";
import { agentService, type Contract, type Ship } from "../../../api/agentService";
import { automationService } from "../../../api/automationService";
import { ApiError } from "../../../api/client";
import { fleetService } from "../../../api/fleetService";
import { navigationService, type SystemWaypointsResponse, type Waypoint } from "../../../api/navigationService";
import type { ShipActions } from "../../../hooks/useShipActions";
import { installMapSize, uninstallMapSize } from "../../../testing/mapSize";
import { HAND_COOLING_REASON, NO_GAS_PROCESSOR, NOT_IN_ORBIT_TO_EXTRACT, NOT_IN_ORBIT_TO_SIPHON, NOT_IN_ORBIT_TO_SURVEY, ALREADY_CHARTED, IN_TRANSIT_TO_CHART, handDrawn, handReason, type HandKind } from "../handActions";
import { IN_TRANSIT_REASON, NEGOTIATE_HELD_REASON, NO_FACTION_REASON, ONE_CONTRACT_REASON, negotiateConditions, negotiateReason } from "../negotiate";
import { ShipSection } from "../ShipSection";
import type { ShipFacts } from "./facts";
import type { Course } from "./types";
import { useWork, type JobId } from "./useWork";
import { goodSprites } from "../../../testing/sprites";

/**
 * The Work tool (meta#398). Criterion 1, per job: the conditions the card lists are the gate's own, so a job shown Ready is
 * never refused for a condition the card lists. The expected value of each case is the gate called on the same input
 * (`handReason`, `negotiateReason`), or, for Mine and Survey, which have no gate function, today's rule written out.
 */

const WP = "X1-A-A1";
const B2 = "X1-A-B2";
const C3 = "X1-A-C3";
const LOCK = "On autopilot. Take manual control first";

const operator: Operator = { isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("tok"), can: () => true };

const part = (symbol: string) => ({ symbol, name: symbol, description: symbol });
type Status = "DOCKED" | "IN_ORBIT" | "IN_TRANSIT";
const FUTURE = "2099-01-01T00:00:00.000Z";
const ship = (status: Status, extra: Partial<Ship> = {}, cargoUnits = 5): Ship =>
  ({
    symbol: "S-1",
    registration: { role: "COMMAND" },
    nav: { systemSymbol: "X1-A", waypointSymbol: WP, status, flightMode: "CRUISE", route: { origin: { symbol: WP }, destination: { symbol: WP }, departureTime: FUTURE, arrival: FUTURE } },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate", moduleSlots: 4, mountingPoints: 2 },
    reactor: part("REACTOR"),
    engine: part("ENGINE"),
    modules: [],
    mounts: [],
    fuel: { current: 50, capacity: 100 },
    cargo: { units: cargoUnits, capacity: 40, inventory: [] },
    cooldown: { shipSymbol: "S-1", totalSeconds: 0, remainingSeconds: 0, expiration: "" },
    ...extra,
  }) as unknown as Ship;
const COOLING = { cooldown: { shipSymbol: "S-1", totalSeconds: 60, remainingSeconds: 60, expiration: FUTURE } } as Partial<Ship>;
const EQUIPPED = { mounts: [part("MOUNT_GAS_SIPHON_I"), part("MOUNT_SENSOR_ARRAY_I")], modules: [part("MODULE_GAS_PROCESSOR_I"), part("MODULE_ORE_REFINERY_I")] } as Partial<Ship>;
const NO_PROCESSOR = { mounts: EQUIPPED.mounts, modules: [part("MODULE_ORE_REFINERY_I")] } as Partial<Ship>;

const row = (w: Partial<Waypoint> = {}) => ({ symbol: WP, type: "PLANET", x: 0, y: 0, traits: [], ...w }) as unknown as Waypoint;
const withFaction = row({ faction: { symbol: "COSMIC" } });
const charted = row({ chart: { waypointSymbol: WP } });
const running = { id: "c-1", accepted: true, fulfilled: false, deadlineToAccept: FUTURE, terms: { deadline: FUTURE, payment: { onAccepted: 1, onFulfilled: 2 }, deliver: [] } } as unknown as Contract;

interface State { name: string; ship: Ship; blocked: string | null; here: Waypoint | undefined; contracts: Contract[]; stored: Waypoint[] }
const STATES: State[] = (["DOCKED", "IN_ORBIT", "IN_TRANSIT"] as const).flatMap((status) =>
  ([
    ["bare", {}], ["equipped", EQUIPPED], ["no processor", NO_PROCESSOR], ["equipped, cooling", { ...EQUIPPED, ...COOLING }], ["cooling", COOLING],
  ] as [string, Partial<Ship>][]).flatMap(([label, extra]) =>
    [
      { tag: "free", blocked: null, here: undefined, contracts: [], stored: [withFaction] },
      { tag: "locked", blocked: LOCK, here: row(), contracts: [], stored: [row()] },
      { tag: "charted, no faction, contract open", blocked: null, here: charted, contracts: [running], stored: [charted] },
    ].map((w) => ({
      name: `${status} ${label}, ${w.tag}`,
      ship: ship(status, extra),
      blocked: w.blocked,
      here: w.here,
      contracts: w.contracts,
      stored: w.stored,
    })),
  ),
);
// Empty hold: only Refine's gate reads it.
const EMPTY_HOLD: State = { name: "orbit, empty hold", ship: ship("IN_ORBIT", EQUIPPED, 0), blocked: null, here: undefined, contracts: [], stored: [] };

let client: QueryClient;
let contracts: Contract[];
let stored: Waypoint[];
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>
    <OperatorContext.Provider value={operator}>{children}</OperatorContext.Provider>
  </QueryClientProvider>
);
const course: Course = { destination: null, setDestination: () => undefined, openTool: () => undefined };

/** The model for a state, once the two reads Negotiate's gate takes have answered. */
async function modelOf(s: State) {
  contracts = s.contracts;
  stored = s.stored;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const facts = { ship: s.ship, here: s.here, waypointData: undefined } as unknown as ShipFacts;
  const actions = { blocked: s.blocked, act: () => undefined, pending: null, surveys: [] } as unknown as ShipActions;
  const hook = renderHook(() => useWork(facts, actions, course), { wrapper });
  await waitFor(() => { expect(client.getQueryState(["contracts"])?.status).toBe("success"); });
  await act(() => new Promise((r) => setTimeout(r, 10)));
  return hook.result.current;
}

beforeEach(() => {
  vi.spyOn(agentService, "getContracts").mockImplementation(() => Promise.resolve(contracts));
  vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation(() => Promise.resolve({ data: stored } as unknown as SystemWaypointsResponse));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the Work jobs: conditions are the gates' own (criterion 1)", () => {
  const cooling = (s: State) => s.ship.cooldown.expiration !== "";

  it("lists the seven jobs for every ship, in a fixed order", async () => {
    for (const s of [STATES[0], STATES[7]]) {
      if (s === undefined) throw new Error("no state");
      expect((await modelOf(s)).jobs.map((j) => j.id)).toEqual(["mine", "survey", "siphon", "refine", "scan", "chart", "negotiate"]);
    }
  });

  it.each([["mine", NOT_IN_ORBIT_TO_EXTRACT], ["survey", NOT_IN_ORBIT_TO_SURVEY]] as const)("%s: today's rule, the lock first, then in orbit, then not cooling down (nothing else is checked)", async (id, notInOrbit) => {
    for (const s of STATES) {
      const job = (await modelOf(s)).jobs.find((j) => j.id === id);
      const expected = s.blocked ?? (s.ship.nav.status !== "IN_ORBIT" ? notInOrbit : cooling(s) ? HAND_COOLING_REASON : undefined);
      expect(job?.reason, s.name).toBe(expected);
      expect(job?.state, s.name).toBe(expected === undefined ? "ready" : expected === HAND_COOLING_REASON ? "cooling" : "unmet");
    }
  });

  const gated: [JobId, HandKind, string][] = [
    ["siphon", "siphon", "Needs a gas siphon"],
    ["refine", "refine", "Needs a refinery"],
    ["scan", "scanSystems", "Needs a sensor array"],
    ["chart", "chart", "never missing"],
  ];
  it.each(gated)("%s: the job's reason is the gate's own (handReason), and a missing part comes right after the lock", async (id, kind, missing) => {
    for (const s of [...STATES, EMPTY_HOLD]) {
      const job = (await modelOf(s)).jobs.find((j) => j.id === id);
      const gate = handReason(kind, { blocked: s.blocked, ship: s.ship, cooling: cooling(s), here: s.here });
      const expected = s.blocked ?? (!handDrawn(kind, s.ship) ? missing : gate);
      expect(job?.reason, s.name).toBe(expected);
      // Ready means no condition the card lists is unmet, and the gate agrees.
      if (job?.state === "ready") {
        expect(job.conditions.every((c) => c.met), s.name).toBe(true);
        expect(gate, s.name).toBeUndefined();
      }
      // The card's first unmet condition is the job's reason (the order itself is pinned by hardcoded cases below).
      const unmet = job?.conditions.filter((c) => !c.met).map((c) => c.reason) ?? [];
      expect(unmet[0], s.name).toBe(job?.reason);
    }
  });

  it("scan: the three buttons share one gate", async () => {
    for (const s of STATES) {
      const job = (await modelOf(s)).jobs.find((j) => j.id === "scan");
      const reasons = (["scanSystems", "scanWaypoints", "scanShips"] as const).map((k) => handReason(k, { blocked: s.blocked, ship: s.ship, cooling: cooling(s), here: s.here }));
      expect(new Set(reasons).size, s.name).toBe(1);
      if (s.blocked === null && handDrawn("scanSystems", s.ship)) expect(job?.reason, s.name).toBe(reasons[0]);
    }
  });

  it("negotiate: the job's reason is the gate's own (negotiateReason)", async () => {
    for (const s of STATES) {
      const job = (await modelOf(s)).jobs.find((j) => j.id === "negotiate");
      const gate = negotiateReason({ blocked: s.blocked, held: false, ship: s.ship, contracts: s.contracts, waypoints: s.stored, now: Date.now() });
      expect(job?.reason, s.name).toBe(gate);
      if (job?.state === "ready") expect(job.conditions.every((c) => c.met), s.name).toBe(true);
    }
  });

  it("two unmet conditions: the gate's order decides, not the order of the ruling", async () => {
    // Siphon docked, cooling, no processor: orbit first, then cooling, then the processor (handReason's own order).
    const s: State = { name: "docked siphon", ship: ship("DOCKED", { ...NO_PROCESSOR, ...COOLING }), blocked: null, here: undefined, contracts: [], stored: [] };
    const siphon = (await modelOf(s)).jobs.find((j) => j.id === "siphon");
    expect(siphon?.conditions.filter((c) => !c.met).map((c) => c.reason)).toEqual([NOT_IN_ORBIT_TO_SIPHON, HAND_COOLING_REASON, NO_GAS_PROCESSOR]);
    expect(siphon?.reason).toBe(NOT_IN_ORBIT_TO_SIPHON);
    // Negotiate under way with a contract open and no faction: transit, then the contract, then the faction.
    const n: State = { name: "negotiate", ship: ship("IN_TRANSIT"), blocked: null, here: undefined, contracts: [running], stored: [row()] };
    const unmet = (await modelOf(n)).jobs.find((j) => j.id === "negotiate")?.conditions.filter((c) => !c.met).map((c) => c.reason);
    expect(unmet?.[0]).toBe("Ship is in transit: it must be at a waypoint");
    expect(unmet).toHaveLength(3);
    // Chart under way at a charted place: transit, then already charted.
    const c: State = { name: "chart", ship: ship("IN_TRANSIT"), blocked: null, here: charted, contracts: [], stored: [charted] };
    const chart = (await modelOf(c)).jobs.find((j) => j.id === "chart");
    expect(chart?.conditions.filter((x) => !x.met).map((x) => x.reason)).toEqual([IN_TRANSIT_TO_CHART, ALREADY_CHARTED]);
    expect(chart?.reason).toBe(IN_TRANSIT_TO_CHART);
    // Negotiate, hardcoded orders. Held and under way: held first (the gate's own list, `held` is not a stored read).
    const input = { blocked: null, held: true, ship: ship("IN_TRANSIT"), contracts: [running], waypoints: [row()], now: Date.now() };
    expect(negotiateConditions(input).filter((x) => !x.met).map((x) => x.reason)).toEqual([NEGOTIATE_HELD_REASON, IN_TRANSIT_REASON, ONE_CONTRACT_REASON, NO_FACTION_REASON]);
    expect(negotiateReason(input)).toBe(NEGOTIATE_HELD_REASON);
    // A contract open and no faction, in orbit: the contract first, then the faction.
    const open = { ...input, held: false, ship: ship("IN_ORBIT") };
    expect(negotiateConditions(open).filter((x) => !x.met).map((x) => x.reason)).toEqual([ONE_CONTRACT_REASON, NO_FACTION_REASON]);
    expect(negotiateReason(open)).toBe(ONE_CONTRACT_REASON);
  });
});

describe("the Work tool on the Ship screen", () => {
  let fleet: Ship[];
  const waypoints = {
    data: [
      { symbol: WP, type: "PLANET", x: 0, y: 0, traits: [] },
      { symbol: B2, type: "MOON", x: 3, y: 4, traits: [], faction: { symbol: "COSMIC" } },
      { symbol: C3, type: "MOON", x: 10, y: 10, traits: [], faction: { symbol: "COSMIC" } },
    ],
  } as unknown as SystemWaypointsResponse;

  const mount = () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <OperatorContext.Provider value={operator}>
          <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
            <ShipSection symbol="S-1" tool="work" />
          </AlertContext.Provider>
        </OperatorContext.Provider>
      </QueryClientProvider>,
    );
  };
  const jobs = async () => within(await screen.findByRole("list", { name: "Jobs" }));
  const pick = async (name: RegExp) => { fireEvent.click((await jobs()).getByRole("button", { name })); };
  const btn = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
  const toolRow = (name: RegExp) => within(screen.getByRole("list", { name: "Ship tools" })).getByRole<HTMLButtonElement>("button", { name });
  /** The list, read without waiting (fake timers stop `findBy`). */
  const jobsNow = () => within(screen.getByRole("list", { name: "Jobs" }));

  beforeEach(() => {
    installMapSize();
    fleet = [ship("IN_ORBIT")];
    contracts = [];
    stored = waypoints.data;
    vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
    vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never);
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
    vi.spyOn(navigationService, "getShipyard").mockRejectedValue(new ApiError(401, "not stored"));
    vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
  });
  afterEach(() => {
    uninstallMapSize();
    vi.useRealTimers();
  });

  it("opens on Mine; the list says Ready for what can act and the reason for the rest; the Work row counts and names the possible jobs", async () => {
    mount();
    const list = await jobs();
    expect(btn("Extract").disabled).toBe(false);
    expect(list.getByRole("button", { name: /^Mine/ }).getAttribute("aria-pressed")).toBe("true");
    expect(list.getByRole("button", { name: /^Mine/ }).textContent).toContain("Ready");
    expect(list.getByRole("button", { name: /^Siphon/ }).textContent).toContain("Needs a gas siphon");
    await waitFor(() => { expect(toolRow(/^Work/).textContent).toContain("possible here: mine, survey, chart"); });
  });

  it("with no job possible the row says none possible here and the first reason, and is not dim", async () => {
    fleet = [ship("IN_TRANSIT")];
    mount();
    await waitFor(() => { expect(toolRow(/^Work/).textContent).toContain("none possible here: Orbit to extract"); });
    expect(toolRow(/^Work/).disabled).toBe(false);
  });

  it("a condition that is not met has its fix beside it: Go to orbit while docked, Open Parts for a missing part (it opens Parts and sends nothing)", async () => {
    fleet = [ship("DOCKED")];
    const orbit = vi.spyOn(fleetService, "orbit").mockResolvedValue({});
    mount();
    await pick(/^Siphon/);
    fireEvent.click(screen.getAllByRole("button", { name: "Open Parts" }).at(0) ?? document.body);
    expect(toolRow(/^Parts/).getAttribute("aria-pressed")).toBe("true");
    expect(orbit).not.toHaveBeenCalled();
  });

  it("Go to orbit is the ship's own orbit action, absent under way", async () => {
    fleet = [ship("DOCKED")];
    const orbit = vi.spyOn(fleetService, "orbit").mockResolvedValue({});
    mount();
    await screen.findByRole("list", { name: "Jobs" });
    const inCard = within(screen.getByRole("region", { name: "Mine job" }));
    fireEvent.click(inCard.getByRole("button", { name: "Go to orbit" }));
    await waitFor(() => { expect(orbit).toHaveBeenCalledWith("S-1", "tok"); });
    cleanup();
    fleet = [ship("IN_TRANSIT")];
    mount();
    await screen.findByRole("list", { name: "Jobs" });
    expect(within(screen.getByRole("region", { name: "Mine job" })).queryByRole("button", { name: "Go to orbit" })).toBeNull();
  });

  it("Set course draws the course to the nearest place with a faction in Fly, and sends no request", async () => {
    const writes = Object.keys(fleetService).map((k) => vi.spyOn(fleetService as unknown as Record<string, () => unknown>, k).mockResolvedValue({}));
    mount();
    await pick(/^Negotiate/);
    await waitFor(() => { expect(btn("Negotiate contract").title).toBe("No faction is present at this waypoint"); });
    // The ship's own waypoint has no faction here: the nearest place that has one is B2 (5 units), not C3.
    fireEvent.click(btn("Set course"));
    expect(toolRow(/^Fly/).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => { expect(document.querySelector(".lcars-fly__course")?.textContent).toBe("To B2 · 5 units"); });
    expect(writes.flatMap((w) => w.mock.calls)).toEqual([]);
  });

  it("no place with a faction known: no Set course, and the condition says none known", async () => {
    stored = [row()];
    vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue({ data: stored } as unknown as SystemWaypointsResponse);
    mount();
    await pick(/^Negotiate/);
    await waitFor(() => { expect(btn("Negotiate contract").title).toBe("No faction is present at this waypoint"); });
    expect(screen.queryByRole("button", { name: "Set course" })).toBeNull();
    expect(screen.getByText("none known")).toBeTruthy();
  });

  it("Extract, then the cooldown: the button is off, the list says Cooling down, and both come back by themselves", async () => {
    vi.spyOn(fleetService, "extract").mockResolvedValue({ data: { extraction: { yield: { symbol: "IRON_ORE", units: 3 } } } });
    mount();
    await screen.findByRole("list", { name: "Jobs" });
    await waitFor(() => { expect(btn("Extract").disabled).toBe(false); });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"], now: Date.now() });
    // The ships copy the action causes to be re-read carries the cooldown (agent-service writes it there).
    const reads = vi.mocked(agentService.getShips);
    fleet = [ship("IN_ORBIT", { cooldown: { shipSymbol: "S-1", totalSeconds: 10, remainingSeconds: 10, expiration: new Date(Date.now() + 10_000).toISOString() } })];
    const before = reads.mock.calls.length;
    fireEvent.click(btn("Extract"));
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(reads.mock.calls.length).toBe(before + 1);
    expect(btn("Extract").disabled).toBe(true);
    expect(btn("Extract").title).toBe("The ship is cooling down");
    expect(jobsNow().getByRole("button", { name: /^Mine/ }).textContent).toContain("Cooling down 0:0");
    expect(screen.getByText("Extracted 3 IRON_ORE")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
    expect(btn("Extract").disabled).toBe(false);
    expect(jobsNow().getByRole("button", { name: /^Mine/ }).textContent).toContain("Ready");
    expect(reads.mock.calls.length).toBe(before + 1);
  });

  it("the last result stays when another job or tool is picked and comes back", async () => {
    vi.spyOn(fleetService, "chart").mockResolvedValue({ data: { chart: { waypointSymbol: WP }, transaction: { totalPrice: 200 } } });
    mount();
    await pick(/^Chart/);
    await waitFor(() => { expect(btn("Chart").disabled).toBe(false); });
    fireEvent.click(btn("Chart"));
    await screen.findByText(`Charted ${WP} · reward 200 credits`);
    fireEvent.click(toolRow(/^Cargo/));
    fireEvent.click(toolRow(/^Work/));
    // The pick resets to Mine on return; the result waits with the job.
    expect((await jobs()).getByRole("button", { name: /^Mine/ }).getAttribute("aria-pressed")).toBe("true");
    await pick(/^Chart/);
    expect(screen.getByText(`Charted ${WP} · reward 200 credits`)).toBeTruthy();
  });

  it("Mine's card offers the surveys held for the ship", async () => {
    vi.spyOn(fleetService, "survey").mockResolvedValue({ data: { surveys: [{ signature: "sig", symbol: B2, size: "SMALL", deposits: [{ symbol: "IRON_ORE" }], expiration: FUTURE }] } });
    mount();
    await pick(/^Survey/);
    await waitFor(() => { expect(btn("Survey").disabled).toBe(false); });
    fireEvent.click(btn("Survey"));
    await screen.findByText("Survey found 1 spot: IRON_ORE");
    await pick(/^Mine/);
    await waitFor(() => { expect(document.querySelector(".lcars-survey-card")).toBeTruthy(); });
    const card = document.querySelector(".lcars-survey-card");
    expect(card && goodSprites(card)).toEqual(["good-IRON_ORE 24"]);
  });
});
