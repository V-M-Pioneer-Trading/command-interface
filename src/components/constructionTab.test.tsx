import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../context/AlertContext";
import { LOG_IN_REASON, OperatorContext, type Operator } from "../context/OperatorContext";
import { agentService } from "../api/agentService";
import { automationService, type AutopilotSnapshot, type ConstructionAnswer, type ConstructionMaterial, type ConstructionWorker } from "../api/automationService";
import { ApiError, NotStoredError } from "../api/client";
import { marketService } from "../api/marketService";
import { navigationService, type SystemWaypointsResponse } from "../api/navigationService";
import { queryKeys } from "../hooks/queryKeys";
import * as chipPlace from "./map/chipPlace";
import { installMapSize, uninstallMapSize } from "../testing/mapSize";
import { fleetEarnings } from "../testing/earnings";
import { OverviewSection } from "./overview/OverviewSection";
import { resetPanelHidden } from "./overview/panelHidden";
import { resetStartDecision } from "./overview/startDecision";

// meta#590: the Construction tab of a system and its block on the strip.

const SYSTEM = "X1-A";
const GATE = "X1-A-I1";
const M1 = "X1-A-M1";
const M2 = "X1-A-M2";
const M3 = "X1-A-M3";
const wp = (symbol: string, type: string, x: number, traits: string[], isUnderConstruction = false) =>
  ({ symbol, type, x, y: 0, traits: traits.map((t) => ({ symbol: t })), isUnderConstruction });
const waypoints = { data: [wp(GATE, "JUMP_GATE", 0, [], true), wp(M1, "PLANET", 40, ["MARKETPLACE"]), wp(M2, "MOON", 80, ["MARKETPLACE"]), wp(M3, "MOON", 120, ["MARKETPLACE"])] } as unknown as SystemWaypointsResponse;

const READ_AT = "2026-12-30T10:00:00.000Z";
const material = (tradeSymbol: string, fulfilled: number, required: number, over: Partial<ConstructionMaterial> = {}): ConstructionMaterial => ({
  tradeSymbol, blockedSince: null, fulfilled, required, remaining: required - fulfilled, state: "no-seller", seller: null, unreadMarkets: null, supplied: null, ...over,
});
const sold = material("FAB_MATS", 40, 100, {
  state: "sold",
  seller: { waypoint: M1, price: 96, readAt: "2026-12-30T09:51:00.000Z", leastCost: 5760 },
  supplied: { units: 30, since: "2026-12-30T07:00:00.000Z" },
});
const none = material("QUANTUM_STABILIZERS", 0, 1);
const unknown = material("ADVANCED_CIRCUITRY", 10, 40, { state: "unknown", unreadMarkets: 4, supplied: { units: 0, since: "2026-12-30T07:00:00.000Z" } });
const answer = (over: Partial<ConstructionAnswer> = {}, project: Partial<NonNullable<ConstructionAnswer["project"]>> = {}): ConstructionAnswer => ({
  systemSymbol: SYSTEM,
  systemStored: true,
  ships: 0,
  project: { waypoint: GATE, type: "JUMP_GATE", readAt: READ_AT, materials: [sold, unknown, none], leastCost: 5760, notInCost: ["ADVANCED_CIRCUITRY", "QUANTUM_STABILIZERS"], ...project },
  ...over,
});
const noProject: ConstructionAnswer = { systemSymbol: SYSTEM, systemStored: true, ships: 0, project: null };

const operator = (over: Partial<Operator> = {}): Operator => ({
  isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("tok"), can: () => true, ...over,
});
const visitor = operator({ isSignedIn: false, getToken: () => Promise.resolve(null), can: () => false });

let read: () => Promise<ConstructionAnswer | null>;
let client: QueryClient;
let snapshot: AutopilotSnapshot;

beforeEach(() => {
  resetPanelHidden();
  resetStartDecision();
  installMapSize();
  read = () => Promise.resolve(answer());
  vi.spyOn(agentService, "getShips").mockResolvedValue([]);
  vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never);
  vi.spyOn(agentService, "getContracts").mockResolvedValue([]);
  vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([[true, 0]]));
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [{ symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: [] }] } as never);
  vi.spyOn(navigationService, "getConstructionSite").mockResolvedValue({ symbol: GATE, site: { isComplete: false, readAt: READ_AT, materials: [{ tradeSymbol: "FAB_MATS", required: 100, fulfilled: 40 }] } });
  vi.spyOn(marketService, "getMarket").mockRejectedValue(new NotStoredError(401));
  vi.spyOn(navigationService, "getShipyard").mockRejectedValue(new ApiError(401, "not stored"));
  vi.spyOn(automationService, "getKnobs").mockResolvedValue([]);
  vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
  snapshot = { status: "armed", mode: "shadow" };
  vi.spyOn(automationService, "getStatus").mockImplementation(() => Promise.resolve(snapshot));
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
  vi.spyOn(automationService, "getConstructionProject").mockImplementation(() => read());
  vi.spyOn(automationService, "setConstructionShips").mockResolvedValue({ systemSymbol: SYSTEM, ships: 2 });
  vi.spyOn(marketService, "getSupplyChain").mockResolvedValue({
    goodSymbol: "FAB_MATS", known: true, truncated: false, marketsStored: 1,
    goods: [{ symbol: "FAB_MATS", madeFrom: ["IRON"], exportedBy: [] }, { symbol: "IRON", madeFrom: [], exportedBy: [M1] }],
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  uninstallMapSize();
});

function mount(op: Operator = operator()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={op}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
          <OverviewSection system={SYSTEM} />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
}
const panel = () => within(screen.getByRole("complementary"));
const tabButton = () => within(screen.getByRole("group", { name: "Overview" })).queryByRole("button", { name: "Construction" });
const stripBlock = () => screen.queryByRole("button", { name: /^Construction · / });
const tab = () => within(panel().getByRole("region", { name: "Construction project" }));
const open = async (op?: Operator) => {
  mount(op);
  fireEvent.click(await screen.findByRole("button", { name: /^Construction · / }));
  return tab();
};
const count = (n: number) => within(tab().getByRole("group", { name: "Ships that work on it" })).getByRole<HTMLButtonElement>("button", { name: String(n) });
const reread = () => act(() => client.refetchQueries({ queryKey: queryKeys.constructionProject(SYSTEM) }));
const sellerWords = () => [...document.querySelectorAll(".lcars-map__seller-label")].map((t) => t.textContent);

describe("the tab and the strip block (meta#590)", () => {
  it.each([["a system without a site", noProject], ["a route the service does not have yet", null]])("%s has neither", async (_name, value) => {
    read = () => Promise.resolve(value);
    mount();
    await screen.findByRole("button", { name: /^Waypoints/ });
    await waitFor(() => { expect(automationService.getConstructionProject).toHaveBeenCalledWith(SYSTEM); });
    await act(() => Promise.resolve());
    expect(tabButton()).toBeNull();
    expect(stripBlock()).toBeNull();
  });

  it("a system with a project has both, and the strip block opens the tab", async () => {
    mount();
    const block = await screen.findByRole("button", { name: /^Construction · / });
    expect(block.textContent).toBe("Construction · Jump gate · 35 % · off");
    expect(tabButton()).toBeTruthy();
    fireEvent.click(block);
    expect(tab().getByText("Jump gate · I1")).toBeTruthy();
    expect(tab().getByText("35 %")).toBeTruthy();
    expect(tab().getByText(/ships leave this system by jump/)).toBeTruthy();
    expect(tabButton()?.getAttribute("aria-pressed")).toBe("true");
  });

  it("the strip block drops a pick and unfolds the panel to show the tab", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Hide panel" }));
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${M1} · PLANET`) }));
    fireEvent.click(await screen.findByRole("button", { name: /^Construction · / }));
    expect(tab().getByText("Jump gate · I1")).toBeTruthy();
  });
});

describe("what it still needs (meta#590)", () => {
  it("words each of the three states, the price with its age, and what the least cost leaves out", async () => {
    const t = await open();
    expect(t.getByText("40 of 100")).toBeTruthy();
    expect(t.getByText(/^Sold at M1 · 96 cr · price read .+ ago · at least 5[.,]760 cr for the rest$/)).toBeTruthy();
    expect(t.getByText("No seller found in this system")).toBeTruthy();
    expect(t.getByText("Unknown · 4 markets not read yet")).toBeTruthy();
    expect(t.getByText(/^at least 5[.,]760 cr$/)).toBeTruthy();
    expect(t.getByText(/Not in it: ADVANCED_CIRCUITRY \(unknown, 4 markets not read yet\), QUANTUM_STABILIZERS \(no seller found\)\./)).toBeTruthy();
  });

  it("says an unknown price age, a finished material, and that there is no price at all", async () => {
    read = () => Promise.resolve(answer({}, {
      materials: [
        { ...sold, seller: { waypoint: M1, price: 96, readAt: null, leastCost: 5760 } },
        material("IRON", 10, 10),
      ],
      leastCost: 0,
      notInCost: [],
    }));
    const t = await open();
    expect(t.getByText(/^Sold at M1 · 96 cr · price age not known · at least 5[.,]760 cr for the rest$/)).toBeTruthy();
    expect(t.getByText("Complete")).toBeTruthy();
  });

  it.each([
    ["no material still needed has a seller", [none, unknown]],
    ["the only priced one is complete", [{ ...sold, fulfilled: 100, remaining: 0, seller: { waypoint: M1, price: 96, readAt: null, leastCost: 0 } }, none]],
  ])("gives no number where %s", async (_name, materials) => {
    read = () => Promise.resolve(answer({}, { materials, leastCost: 0, notInCost: ["QUANTUM_STABILIZERS"] }));
    const t = await open();
    expect(t.getByText("Unknown: no price is known for what is still needed")).toBeTruthy();
    expect(t.getByText(/Not in it: QUANTUM_STABILIZERS \(no seller found\)\./)).toBeTruthy();
    expect(t.queryByText(/at least 0 cr/)).toBeNull();
  });

  it("says how much was brought since when, with the pace measured up to the site's read, and an unknown one in words", async () => {
    const t = await open();
    // 30 units in the 3 h up to the read, 60 to go.
    expect(t.getByText(/^30 FAB_MATS since .+ · at this pace the rest takes about 6 h \(measured, not a forecast\)$/)).toBeTruthy();
    expect(t.getByText(/^0 ADVANCED_CIRCUITRY since /)).toBeTruthy();
    expect(t.getByText("QUANTUM_STABILIZERS: not known, the site was not read lately")).toBeTruthy();
    expect(t.queryByText(/last 6/)).toBeNull();
    expect(t.getByText(/^Site read .+ ago$/)).toBeTruthy();
  });

  it("gives no pace over an empty span", async () => {
    read = () => Promise.resolve(answer({}, { materials: [{ ...sold, supplied: { units: 30, since: READ_AT } }] }));
    const t = await open();
    expect(t.getByText(/^30 FAB_MATS since /).textContent).not.toContain("pace");
  });

  it("says there is nothing to compare with on the first look, not 0", async () => {
    read = () => Promise.resolve(answer({}, { materials: [{ ...sold, supplied: { units: 0, since: READ_AT } }] }));
    const t = await open();
    expect(t.getByText("FAB_MATS: nothing to compare with yet")).toBeTruthy();
    expect(t.queryByText(/^0 FAB_MATS/)).toBeNull();
  });

  it("marks the seller of a clicked material on the map, and reads only what it is made from", async () => {
    const t = await open();
    expect(sellerWords()).toEqual([]);
    expect(marketService.getSupplyChain).not.toHaveBeenCalled();
    fireEvent.click(t.getByRole("button", { name: /FAB_MATS/ }));
    expect(sellerWords()).toEqual(["Sells FAB_MATS"]);
    await t.findByRole("list", { name: "Inputs of FAB_MATS" });
    expect(marketService.getSupplyChain).toHaveBeenCalledTimes(1);
    expect(marketService.getMarket).not.toHaveBeenCalled();
    fireEvent.click(panel().getByRole("button", { name: /^Waypoints/ }));
    expect(sellerWords()).toEqual([]);
  });

  it("marks every market the Made from answer names for the material, with no request of its own", async () => {
    vi.spyOn(marketService, "getSupplyChain").mockResolvedValue({
      goodSymbol: "FAB_MATS", known: true, truncated: false, marketsStored: 2,
      goods: [{ symbol: "FAB_MATS", madeFrom: ["IRON"], exportedBy: [M2, M1] }, { symbol: "IRON", madeFrom: [], exportedBy: [M3] }],
    });
    const t = await open();
    fireEvent.click(t.getByRole("button", { name: /FAB_MATS/ }));
    await waitFor(() => { expect(sellerWords()).toEqual(["Sells FAB_MATS", "Sells FAB_MATS"]); });
    expect(marketService.getSupplyChain).toHaveBeenCalledTimes(1);
    expect(marketService.getMarket).not.toHaveBeenCalled();
    expect(t.getByText(/^Sold at M1 · /)).toBeTruthy();
  });

  it("an unread site says so and shows no numbers", async () => {
    read = () => Promise.resolve(answer({}, { readAt: null, materials: [], leastCost: null, notInCost: [] }));
    const t = await open();
    expect(stripBlock()?.textContent).toBe("Construction · Jump gate · not read yet · off");
    expect(t.getByText("Not read yet")).toBeTruthy();
    expect(t.queryByText(/%| cr| of /)).toBeNull();
    fireEvent.click(t.getByRole("button", { name: "Open I1 to read the site ›" }));
    expect(panel().getByRole("region", { name: "Construction" })).toBeTruthy();
  });

  it("reads the project again after the place panel read the site", async () => {
    vi.spyOn(navigationService, "readConstructionSite").mockResolvedValue({ symbol: GATE, site: { isComplete: false, readAt: READ_AT, materials: [] } });
    mount();
    await screen.findByRole("button", { name: /^Construction · / });
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${GATE} · JUMP_GATE`) }));
    fireEvent.click(await panel().findByRole("button", { name: "Read again" }));
    await waitFor(() => { expect(automationService.getConstructionProject).toHaveBeenCalledTimes(2); });
  });

  it("links the place panel's block to the tab", async () => {
    mount();
    await screen.findByRole("button", { name: /^Construction · / });
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${GATE} · JUMP_GATE`) }));
    fireEvent.click(await panel().findByRole("button", { name: "Construction tab ›" }));
    expect(tab().getByText("Jump gate · I1")).toBeTruthy();
  });

  it("the place panel's link opens a folded panel on the tab", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Hide panel" }));
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${GATE} · JUMP_GATE`) }));
    fireEvent.click(await panel().findByRole("button", { name: "Construction tab ›" }));
    expect(tab().getByText("Jump gate · I1")).toBeTruthy();
  });

  it("reserves room for both lines where a seller is under construction itself", async () => {
    vi.spyOn(marketService, "getSupplyChain").mockResolvedValue({
      goodSymbol: "FAB_MATS", known: true, truncated: false, marketsStored: 1, goods: [{ symbol: "FAB_MATS", madeFrom: [], exportedBy: [GATE] }],
    });
    const boxes = vi.spyOn(chipPlace, "labelBoxes");
    const t = await open();
    fireEvent.click(t.getByRole("button", { name: /FAB_MATS/ }));
    await waitFor(() => { expect(boxes.mock.lastCall?.[2]?.get(GATE)).toBe("Under construction · 40 % · Sells FAB_MATS"); });
  });

  it("the strip block is shut with a reason where there is no map to open the tab on", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue({ data: [] } as unknown as SystemWaypointsResponse);
    mount();
    const block = await screen.findByRole<HTMLButtonElement>("button", { name: /^Construction · / });
    expect(block.disabled).toBe(true);
    expect(block.title).toBe("The tab needs the system's map, which is not shown");
  });

  it("says when the number was sent but not read back", async () => {
    await open();
    read = () => Promise.reject(new ApiError(503, "busy"));
    fireEvent.click(count(2));
    expect(await tab().findByText("Sent, but not read back yet: the number shown is from before the press.")).toBeTruthy();
    read = () => Promise.resolve(answer({ ships: 2 }));
    await reread();
    await waitFor(() => { expect(tab().queryByText(/not read back/)).toBeNull(); });
  });

  it("says nothing of an unread press once a read answered it and a later poll got 503", async () => {
    await open();
    read = () => Promise.resolve(answer({ ships: 2 }));
    fireEvent.click(count(2));
    await waitFor(() => { expect(count(2).getAttribute("aria-pressed")).toBe("true"); });
    await waitFor(() => { expect(count(3).disabled).toBe(false); });
    read = () => Promise.reject(new ApiError(503, "busy"));
    await reread();
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(tab().queryByText(/not read back/)).toBeNull();
  });

  it("says when a later read did not answer and shows no old number, but keeps the answer through a 503", async () => {
    await open();
    read = () => Promise.reject(new ApiError(503, "busy"));
    await reread();
    expect(tab().getByText("40 of 100")).toBeTruthy();
    read = () => Promise.reject(new ApiError(502, "store"));
    await reread();
    expect(tab().getByText("The project read did not answer")).toBeTruthy();
    expect(tab().queryByText("40 of 100")).toBeNull();
    expect(stripBlock()?.textContent).toBe("Construction · Jump gate · — · —");
    expect(count(2).disabled).toBe(true);
  });
});

describe("how many ships work on it (meta#590)", () => {
  it("says what 0 and a number above 0 do, without claiming that ships work", async () => {
    let t = await open();
    expect(t.getByText(/^0 is off/)).toBeTruthy();
    read = () => Promise.resolve(answer({ ships: 3 }));
    await reread();
    await waitFor(() => { expect(count(3).getAttribute("aria-pressed")).toBe("true"); });
    t = tab();
    expect(stripBlock()?.textContent).toBe("Construction · Jump gate · 35 % · 3 ships");
    expect(t.getByText(/^Set to 3\. No ship works on a site by itself yet/)).toBeTruthy();
    expect(count(3).getAttribute("aria-pressed")).toBe("true");
    expect(t.getByText(/The site was read .+ ago; read it again in I1's place panel\./)).toBeTruthy();
    expect(t.queryByText(/every 5 minutes/)).toBeNull();
  });

  it("above 0 on an unread site says where to read it", async () => {
    read = () => Promise.resolve(answer({ ships: 2 }, { readAt: null, materials: [], leastCost: null, notInCost: [] }));
    const t = await open();
    expect(t.getByText(/The site is not read yet; read it in I1's place panel\./)).toBeTruthy();
  });

  it("sends one call per press, shows nothing before the read back, then the read number", async () => {
    await open();
    let answered: (v: ConstructionAnswer) => void = () => undefined;
    read = () => new Promise((resolve) => { answered = resolve; });
    fireEvent.click(count(2));
    fireEvent.click(count(2));
    await waitFor(() => { expect(automationService.getConstructionProject).toHaveBeenCalledTimes(2); });
    expect(automationService.setConstructionShips).toHaveBeenCalledTimes(1);
    expect(automationService.setConstructionShips).toHaveBeenCalledWith(SYSTEM, 2, "tok");
    expect(count(0).getAttribute("aria-pressed")).toBe("true");
    expect(count(2).disabled).toBe(true);
    await act(async () => { answered(answer({ ships: 2 })); await Promise.resolve(); });
    await waitFor(() => { expect(count(2).getAttribute("aria-pressed")).toBe("true"); });
    expect(count(3).disabled).toBe(false);
  });

  it("says a failed press and keeps the old number", async () => {
    vi.spyOn(automationService, "setConstructionShips").mockRejectedValue(new ApiError(500, "boom"));
    const t = await open();
    fireEvent.click(count(2));
    expect((await t.findByRole("alert")).textContent).toBe("The number was not confirmed: boom");
    await waitFor(() => { expect(count(0).disabled).toBe(false); });
    expect(count(0).getAttribute("aria-pressed")).toBe("true");
  });

  it("is disabled with the reason for a visitor and without fleet:control", async () => {
    await open(visitor);
    expect(count(2).disabled).toBe(true);
    expect(tab().getByRole("group", { name: "Ships that work on it" }).title).toBe(LOG_IN_REASON);
    cleanup();
    resetStartDecision();
    await open(operator({ can: () => false }));
    expect(count(2).disabled).toBe(true);
    expect(tab().getByRole("group", { name: "Ships that work on it" }).title).toContain("fleet:control");
  });
});

describe("the ships on the site (meta#590)", () => {
  const worker = (shipSymbol: string, phase: ConstructionWorker["phase"]): ConstructionWorker =>
    ({ shipSymbol, phase, tradeSymbol: phase === null ? null : "FAB_MATS", units: phase === null ? null : 40 });
  const withWorkers = (ships: number, workers: ConstructionWorker[], waitingFor: string | null = null) => {
    read = () => Promise.resolve(answer({ ships }, { workers, waitingFor }));
  };
  const workerLines = () => within(tab().getByRole("list", { name: "Ships on it" })).getAllByRole("listitem").map((li) => li.textContent);

  it("lists each ship with its material, units and step, against the number wanted", async () => {
    withWorkers(3, [worker("S-1", "CONSTRUCTION_BUY"), worker("S-2", null)], "reserve-floor");
    const t = await open();
    expect(t.getByText("2 of 3 ships on it")).toBeTruthy();
    expect(workerLines()).toEqual(["S-1 ›buying · 40 FAB_MATS", "S-2 ›between two cycles"]);
    expect(t.getByRole<HTMLAnchorElement>("link", { name: "S-1 ›" }).getAttribute("href")).toBe("#/ship/S-1");
    expect(t.getByText("No other ship joins: the money above the reserve does not cover a load yet.")).toBeTruthy();
    expect(t.queryByText(/the autopilot assigns none/)).toBeNull();
    expect(await t.findByText(/in Shadow, so nothing flies by itself/)).toBeTruthy();
  });

  it.each([
    ["no-seller", "no known market sells it"],
    ["no-ship", "no ship can take it"],
  ])("with no ship says why: %s", async (reason, words) => {
    withWorkers(1, [], reason);
    const t = await open();
    expect(t.getByText("0 of 1 ship on it")).toBeTruthy();
    expect(t.getByText(`No ship is on it: ${words}.`)).toBeTruthy();
    expect(t.queryByRole("list", { name: "Ships on it" })).toBeNull();
  });

  it("claims nothing about flying while Live", async () => {
    snapshot = { status: "armed", mode: "live" };
    withWorkers(1, [worker("S-1", "CONSTRUCTION_SUPPLY")]);
    const t = await open();
    await waitFor(() => { expect(automationService.getStatus).toHaveBeenCalled(); });
    await act(() => Promise.resolve());
    expect(t.queryByText(/nothing flies by itself/)).toBeNull();
  });

  it("at 0 with no ship shows no list", async () => {
    withWorkers(0, []);
    const t = await open();
    expect(t.queryByText(/ships? on it/)).toBeNull();
    expect(t.getByText(/^0 is off/)).toBeTruthy();
  });

  it("at 0 with ships still on it says the site is off and what they still do", async () => {
    withWorkers(0, [worker("S-1", "CONSTRUCTION_SUPPLY"), worker("S-2", "CONSTRUCTION_TRAVEL_TO_MARKET")]);
    const t = await open();
    expect(t.getByText(/^0 is off: the site is off, and nothing more is bought for it\./)).toBeTruthy();
    expect(t.getByText("2 ships are still on it: each brings what it has aboard, if anything, then leaves.")).toBeTruthy();
    expect(t.queryByText(/of 0 ships/)).toBeNull();
    expect(workerLines()).toHaveLength(2);
  });

  it("with one ship still on a site at 0 says so in the singular", async () => {
    withWorkers(0, [worker("S-1", "CONSTRUCTION_SUPPLY")]);
    const t = await open();
    expect(t.getByText("1 ship is still on it: it brings what it has aboard, if anything, then leaves.")).toBeTruthy();
  });

  it.each([
    [2, "2 ships on it, 1 set", "1 more than set: it brings what it has aboard, if anything, then leaves."],
    [3, "3 ships on it, 1 set", "2 more than set: they bring what they have aboard, if anything, then leave."],
  ])("with %i ships for a number of 1 says the extra ones leave", async (n, head, sentence) => {
    withWorkers(1, Array.from({ length: n }, (_, i) => worker(`S-${String(i + 1)}`, "CONSTRUCTION_SUPPLY")));
    const t = await open();
    expect(t.getByText(head)).toBeTruthy();
    expect(t.getByText(sentence)).toBeTruthy();
    expect(t.queryByText(/of 1 ship/)).toBeNull();
  });

  it("says to read a site first that was never read", async () => {
    read = () => Promise.resolve(answer({ ships: 1 }, { workers: [], waitingFor: "site-not-read", readAt: null, materials: [] }));
    const t = await open();
    expect(t.getByText("No ship is on it: read the site first.")).toBeTruthy();
  });

  it("says to read a site again that was already read", async () => {
    withWorkers(1, [], "site-not-read");
    const t = await open();
    expect(t.getByText("No ship is on it: read the site again first.")).toBeTruthy();
  });

  it("says a blocked material on its line", async () => {
    read = () => Promise.resolve(answer({ ships: 1 }, { workers: [], waitingFor: null, materials: [{ ...sold, blockedSince: READ_AT }] }));
    const t = await open();
    expect(t.getByText(/not bought since .* until the site is read again/)).toBeTruthy();
  });

  it("is as before against a service without workers", async () => {
    read = () => Promise.resolve(answer({ ships: 2 }));
    const t = await open();
    expect(t.getByText(/No ship works on a site by itself yet: the autopilot assigns none\./)).toBeTruthy();
    expect(t.queryByText(/ships? on it/)).toBeNull();
    expect(t.queryByText(/nothing flies by itself/)).toBeNull();
    expect(t.queryByText(/not bought since/)).toBeNull();
  });
});
