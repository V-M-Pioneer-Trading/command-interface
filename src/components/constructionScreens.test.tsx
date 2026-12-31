import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../context/AlertContext";
import { LOG_IN_REASON, OperatorContext, type Operator } from "../context/OperatorContext";
import { agentService, type Ship } from "../api/agentService";
import { automationService } from "../api/automationService";
import { ApiError, NotStoredError, WriteTimeoutError } from "../api/client";
import { fleetService } from "../api/fleetService";
import { marketService } from "../api/marketService";
import { navigationService, type ConstructionSiteResponse, type Market, type SystemWaypointsResponse } from "../api/navigationService";
import { HOLD_MARGIN_MS, resetSupplyHold } from "../hooks/purchaseHold";
import { installMapSize, uninstallMapSize } from "../testing/mapSize";
import { fleetEarnings } from "../testing/earnings";
import { OverviewSection } from "./overview/OverviewSection";
import { resetPanelHidden } from "./overview/panelHidden";
import { resetStartDecision } from "./overview/startDecision";
import { ShipSection } from "./ship/ShipSection";
import { SectionCell } from "./layout/SectionCell";
import { useRoute } from "../routing/route";
import { goodSprites } from "../testing/sprites";

// meta#521: construction sites on the map and the place panel, "Read site" / "Read again", and Supply in Cargo.

const SYSTEM = "X1-A";
const GATE = "X1-A-I1"; // under construction
const M1 = "X1-A-M1"; // a market
const wp = (symbol: string, type: string, x: number, traits: string[], isUnderConstruction = false) =>
  ({ symbol, type, x, y: 0, traits: traits.map((t) => ({ symbol: t })), isUnderConstruction });
const waypoints = { data: [wp(GATE, "JUMP_GATE", 0, [], true), wp(M1, "PLANET", 40, ["MARKETPLACE"])] } as unknown as SystemWaypointsResponse;
const ship = (symbol: string, status: string, at: string, inventory: { symbol: string; units: number }[]) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: SYSTEM,
      waypointSymbol: at,
      status,
      flightMode: "CRUISE",
      route: { origin: { symbol: at }, destination: { symbol: at }, departureTime: "2099-01-01T00:00:00.000Z", arrival: "2099-01-01T00:05:00.000Z" },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate", moduleSlots: 1, mountingPoints: 1 },
    reactor: { symbol: "R" },
    engine: { symbol: "E" },
    modules: [],
    mounts: [],
    fuel: { current: 5, capacity: 10 },
    cargo: { units: inventory.reduce((n, i) => n + i.units, 0), capacity: 40, inventory },
    cooldown: { shipSymbol: symbol, totalSeconds: 0, remainingSeconds: 0, expiration: "" },
  }) as unknown as Ship;

const site = (fulfilled: number, isComplete = false, readAt = "2026-12-30T10:00:00.000Z"): ConstructionSiteResponse => ({
  symbol: GATE,
  site: { isComplete, readAt, materials: [{ tradeSymbol: "FAB_MATS", required: 10, fulfilled }] },
});
const unstored: ConstructionSiteResponse = { symbol: GATE, site: null };

const operator = (over: Partial<Operator> = {}): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
  ...over,
});
const visitor = operator({ isSignedIn: false, getToken: () => Promise.resolve(null), can: () => false });

let fleet: Ship[];
let stored: ConstructionSiteResponse;
let alerts: string[];
let client: QueryClient;

beforeEach(() => {
  resetPanelHidden();
  resetStartDecision();
  resetSupplyHold();
  installMapSize();
  alerts = [];
  fleet = [ship("S-1", "DOCKED", GATE, [{ symbol: "FAB_MATS", units: 8 }]), ship("S-2", "DOCKED", GATE, [{ symbol: "IRON_ORE", units: 2 }])];
  stored = site(4);
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
  vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never);
  vi.spyOn(agentService, "getContracts").mockResolvedValue([]);
  vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([[true, 0]]));
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: [{ symbol: SYSTEM, charted: true, x: 0, y: 0, type: "ORANGE_STAR", connections: [] }] } as never);
  vi.spyOn(navigationService, "getConstructionSite").mockImplementation(() => Promise.resolve(stored));
  vi.spyOn(navigationService, "readConstructionSite").mockImplementation(() => Promise.resolve(site(5)));
  vi.spyOn(navigationService, "getMarket").mockImplementation((symbol) =>
    symbol === M1 ? Promise.resolve({ tradeGoods: [{ symbol: "FAB_MATS", purchasePrice: 7, sellPrice: 6 }] } as unknown as Market) : Promise.reject(new NotStoredError(401)),
  );
  vi.spyOn(navigationService, "getShipyard").mockRejectedValue(new ApiError(401, "not stored"));
  vi.spyOn(automationService, "getKnobs").mockResolvedValue([]);
  vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
  vi.spyOn(marketService, "getSupplyChain").mockResolvedValue({
    goodSymbol: "FAB_MATS", known: true, truncated: false, marketsStored: 1,
    goods: [{ symbol: "FAB_MATS", madeFrom: ["IRON"], exportedBy: [] }, { symbol: "IRON", madeFrom: [], exportedBy: [M1] }],
  });
  vi.spyOn(fleetService, "supplyConstruction").mockResolvedValue({ data: {} });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  uninstallMapSize();
});

function mount(node: React.ReactNode, op: Operator = operator()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={op}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>{node}</AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
}
const mapButton = () => screen.findByRole("button", { name: new RegExp(`^${GATE} · JUMP_GATE`) });
const panel = () => within(screen.getByRole("complementary"));
const block = () => within(panel().getByRole("region", { name: "Construction" }));
const overview = async (op?: Operator) => {
  mount(<OverviewSection system={SYSTEM} />, op);
  await mapButton();
};
const pickGate = async () => { fireEvent.click(await mapButton()); };
const marks = () => [...document.querySelectorAll(".lcars-map__construction-label")].map((t) => [...t.querySelectorAll("tspan")].map((line) => line.textContent).join(" · "));

describe("a waypoint under construction on the map (meta#521)", () => {
  it("is marked on the map and in the list, with the percentage of the stored site, and picking it reads no game", async () => {
    await overview();
    await waitFor(() => { expect(marks()).toEqual(["Under construction · 40 %"]); });
    fireEvent.click(panel().getByRole("button", { name: /^Waypoints/ }));
    expect(panel().getByText("Under construction · 40 %")).toBeTruthy();
    await pickGate();
    expect(navigationService.getConstructionSite).toHaveBeenCalledTimes(1);
    expect(navigationService.getConstructionSite).toHaveBeenCalledWith(GATE);
    expect(navigationService.readConstructionSite).not.toHaveBeenCalled();
  });

  it("an unread site is marked without a number, lists none, and Read site sends one press", async () => {
    stored = unstored;
    await overview();
    await pickGate();
    await block().findByText("Not read yet");
    expect(marks()).toEqual(["Under construction"]);
    expect(block().queryByText(/ of /)).toBeNull();
    fireEvent.click(block().getByRole("button", { name: "Read site" }));
    await block().findByText("5 of 10");
    expect(navigationService.readConstructionSite).toHaveBeenCalledTimes(1);
    expect(navigationService.readConstructionSite).toHaveBeenCalledWith(GATE, "tok");
    expect(marks()).toEqual(["Under construction · 50 %"]);
  });

  it("says when the numbers were read, offers Read again, and shows a refusal in words", async () => {
    vi.spyOn(navigationService, "readConstructionSite").mockRejectedValue(new ApiError(409, "Conflict"));
    await overview();
    await pickGate();
    await block().findByText("4 of 10");
    expect(block().getByText(/^Read .+ ago$|^Read just now$/)).toBeTruthy();
    fireEvent.click(block().getByRole("button", { name: "Read again" }));
    expect((await block().findByRole("alert")).textContent).toContain("not under construction");
    expect(navigationService.readConstructionSite).toHaveBeenCalledTimes(1);
  });

  it("disables the read for a visitor and for an account without universe:refresh", async () => {
    await overview(visitor);
    await pickGate();
    const button = await block().findByRole<HTMLButtonElement>("button", { name: "Read again" });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(LOG_IN_REASON);
    cleanup();
    resetStartDecision();
    await overview(operator({ can: () => false }));
    await pickGate();
    expect((await block().findByRole("button", { name: "Read again" })).title).toContain("universe:refresh");
  });

  it("shows no numbers when the stored read fails", async () => {
    vi.spyOn(navigationService, "getConstructionSite").mockRejectedValue(new ApiError(500, "boom"));
    await overview();
    await pickGate();
    await block().findByText(/^—/);
    expect(marks()).toEqual(["Under construction"]);
  });

  it("names the markets that sell a material only once its row is picked", async () => {
    await overview();
    await pickGate();
    const material = await block().findByRole("button", { name: /FAB_MATS/ });
    expect(navigationService.getMarket).not.toHaveBeenCalled();
    expect(goodSprites(material)).toEqual(["good-FAB_MATS 24"]);
    fireEvent.click(material);
    await block().findByText(`${M1} sells at 7 · buys at 6`);
  });

  it("links each ship here that carries a needed good to its Cargo tool", async () => {
    await overview();
    await pickGate();
    const link = await panel().findByRole("link", { name: "Supply ›" });
    expect(panel().getAllByRole("link", { name: "Supply ›" })).toHaveLength(1);
    expect(link.getAttribute("href")).toBe("#/ship/S-1/cargo");
  });

  it("a finished site loses mark and block by itself though the waypoint still says under construction", async () => {
    await overview();
    await pickGate();
    await block().findByText("4 of 10");
    stored = site(10, true);
    await act(async () => { await client.refetchQueries({ queryKey: ["construction"] }); });
    await waitFor(() => { expect(panel().queryByRole("region", { name: "Construction" })).toBeNull(); });
    expect(marks()).toEqual([]);
  });

  it("a place link picks the place", async () => {
    mount(<OverviewSection system={SYSTEM} place={GATE} />);
    expect(await screen.findByRole("region", { name: "Construction" })).toBeTruthy();
  });
});

const cargo = async (op?: Operator, good = "FAB_MATS") => {
  mount(<ShipSection symbol="S-1" tool="cargo" />, op);
  const row = (await screen.findByText(good)).closest("button");
  if (!row) throw new Error("no row");
  fireEvent.click(row);
};
const actionNames = () => within(screen.getByRole("group", { name: "Action" })).getAllByRole("button").map((b) => b.textContent);
const press = async (name: string) => {
  const button = await screen.findByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => { expect(button.disabled).toBe(false); });
  fireEvent.click(button);
  return button;
};

describe("Supply in Cargo (meta#521)", () => {
  it("takes at most what the site still needs, sends one call per press and reads hold and site again", async () => {
    await cargo();
    await press("Supply");
    await press("Max");
    const [hold, sites] = [vi.mocked(agentService.getShips).mock.calls.length, vi.mocked(navigationService.getConstructionSite).mock.calls.length];
    await press("Supply 6 FAB_MATS");
    await waitFor(() => { expect(fleetService.supplyConstruction).toHaveBeenCalledWith("S-1", GATE, "FAB_MATS", 6, "tok"); });
    await waitFor(() => {
      expect(navigationService.getConstructionSite).toHaveBeenCalledTimes(sites + 1);
      expect(agentService.getShips).toHaveBeenCalledTimes(hold + 1);
    });
    expect(fleetService.supplyConstruction).toHaveBeenCalledTimes(1);
  });

  it("is not offered for a good the site does not need, away from the site, or with an unread site", async () => {
    stored = site(10);
    await cargo();
    await screen.findByRole("group", { name: "Action" });
    expect(actionNames()).not.toContain("Supply");
    cleanup();
    stored = site(4);
    fleet = [ship("S-1", "DOCKED", M1, [{ symbol: "FAB_MATS", units: 8 }])];
    await cargo();
    await screen.findByRole("group", { name: "Action" });
    expect(actionNames()).not.toContain("Supply");
    cleanup();
    stored = unstored;
    fleet = [ship("S-1", "DOCKED", GATE, [{ symbol: "FAB_MATS", units: 8 }])];
    await cargo();
    await screen.findByText(/Construction site not read/);
    expect(actionNames()).not.toContain("Supply");
    expect(screen.getByRole("link", { name: "Site panel ›" }).getAttribute("href")).toBe(`#/system/${SYSTEM}/place/${GATE}`);
  });

  it("is drawn disabled with Log in to do this for a visitor", async () => {
    await cargo(visitor);
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Supply" });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(LOG_IN_REASON);
  });

  it("a refusal (4xx) re-reads hold and site and holds nothing", async () => {
    vi.spyOn(fleetService, "supplyConstruction").mockRejectedValue(new ApiError(400, "the site does not take this"));
    await cargo();
    await press("Supply");
    await press("Supply 1 FAB_MATS");
    await waitFor(() => { expect(navigationService.getConstructionSite).toHaveBeenCalledTimes(2); });
    expect(alerts).toEqual(["the site does not take this"]);
    await press("Supply 1 FAB_MATS");
    await waitFor(() => { expect(fleetService.supplyConstruction).toHaveBeenCalledTimes(2); });
  });

  it.each<[string, Error]>([
    ["a 5xx", new ApiError(502, "bad gateway")],
    ["no answer", new WriteTimeoutError()],
    ["a lost connection", new TypeError("Failed to fetch")],
  ])("after %s says the goods may be gone and stays shut until a reconcile settled after the margin", async (_, error) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let reconciled = "2026-12-30T10:00:00.000Z";
    vi.spyOn(agentService, "getCopyStatus").mockImplementation(() => Promise.resolve({ lastReconciledAt: reconciled } as never));
    vi.spyOn(fleetService, "supplyConstruction").mockRejectedValue(error);
    await cargo();
    await press("Supply");
    await press("Supply 1 FAB_MATS");
    await screen.findByText(/the goods may be gone\. Supply stays shut/);
    expect(alerts[0]).toContain("the goods may be gone");
    await waitFor(() => { expect(navigationService.getConstructionSite).toHaveBeenCalledTimes(2); });
    const shut = () => screen.getByRole<HTMLButtonElement>("button", { name: "Supply 1 FAB_MATS" });
    expect(shut().disabled).toBe(true);
    fireEvent.click(shut());
    await act(async () => { await vi.advanceTimersByTimeAsync(HOLD_MARGIN_MS + 21_000); });
    expect(shut().disabled).toBe(true);
    reconciled = "2026-12-30T10:05:00.000Z";
    await act(async () => { await vi.advanceTimersByTimeAsync(21_000); });
    await waitFor(() => { expect(shut().disabled).toBe(false); });
    expect(screen.getByText(/may be out of date/)).toBeTruthy();
    expect(fleetService.supplyConstruction).toHaveBeenCalledTimes(1);
  });

  it("while held, points at the site that was supplied, also from a ship that is somewhere else", async () => {
    vi.spyOn(fleetService, "supplyConstruction").mockRejectedValue(new ApiError(502, "bad gateway"));
    await cargo();
    await press("Supply");
    await press("Supply 1 FAB_MATS");
    await screen.findByText(/Supply stays shut/);
    cleanup();
    fleet = [ship("S-1", "DOCKED", M1, [{ symbol: "FAB_MATS", units: 8 }])];
    mount(<ShipSection symbol="S-1" tool="cargo" />);
    await screen.findByText(/Supply stays shut/);
    expect(screen.getByRole("link", { name: "the site's panel ›" }).getAttribute("href")).toBe(`#/system/${SYSTEM}/place/${GATE}`);
  });
});

describe("Made from under a construction material (meta#523)", () => {
  it("reads nothing before a material is picked, then lists what it is made from with links to the market and the good", async () => {
    await overview(visitor);
    await pickGate();
    const material = await block().findByRole("button", { name: /FAB_MATS/ });
    expect(marketService.getSupplyChain).not.toHaveBeenCalled();
    fireEvent.click(material);
    const list = within(await block().findByRole("list", { name: "Inputs of FAB_MATS" }));
    expect(list.getByRole("link", { name: "IRON" }).getAttribute("href")).toBe("#/trading/X1-A/IRON");
    expect(list.getByRole("link", { name: "M1" }).getAttribute("href")).toBe(`#/system/X1-A/place/${M1}`);
    expect(marketService.getSupplyChain).toHaveBeenCalledTimes(1);
  });
});

describe("the market link under a material, on the real map screen (meta#523)", () => {
  function Routed() {
    return <SectionCell route={useRoute()} />;
  }
  afterEach(() => { window.history.replaceState(null, "", "/"); });

  it("picks that market on the map already open", async () => {
    window.history.replaceState(null, "", `#/system/${SYSTEM}/place/${GATE}`);
    mount(<Routed />, visitor);
    await screen.findByRole("region", { name: "Construction" });
    fireEvent.click(await block().findByRole("button", { name: /FAB_MATS/ }));
    fireEvent.click(await block().findByRole("link", { name: "M1" }));
    await waitFor(() => { expect(panel().queryByRole("region", { name: "Construction" })).toBeNull(); });
    expect(screen.getByRole("complementary").textContent).toContain("M1");
    await waitFor(() => { expect(window.location.hash).toBe(`#/system/${SYSTEM}`); });
  });
});
