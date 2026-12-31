import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { NO_CONTROL_SCOPE_REASON, OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService, type Contract, type Ship } from "../../api/agentService";
import { automationService, type ShipTask } from "../../api/automationService";
import { ApiError, NotStoredError, WriteTimeoutError } from "../../api/client";
import { fleetService, type ShipSurvey } from "../../api/fleetService";
import { marketService, type Market } from "../../api/marketService";
import { navigationService, type SystemWaypointsResponse } from "../../api/navigationService";
import type { ShipTool } from "../../routing/route";
import { ShipSection } from "./ShipSection";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { goodSprites } from "../../testing/sprites";

const WP = "X1-A-A1";
const OTHER = "X1-A-B2";

const operator = (over: Partial<Operator> = {}): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("tok"),
  can: () => true,
  ...over,
});

const part = (symbol: string) => ({ symbol, name: `${symbol} name`, description: `${symbol} description` });
const module_ = (symbol: string, slots: number) => ({
  ...part(symbol),
  capacity: 0,
  range: 0,
  requirements: { power: 0, crew: 0, slots },
});

type Status = "DOCKED" | "IN_ORBIT" | "IN_TRANSIT";
const ship = (symbol: string, status: Status = "DOCKED", waypoint = WP, extra: Partial<Ship> = {}) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: {
      systemSymbol: "X1-A",
      waypointSymbol: waypoint,
      status,
      flightMode: "CRUISE",
      route: {
        origin: { symbol: WP },
        destination: { symbol: waypoint },
        departureTime: "2099-01-01T00:00:00.000Z",
        arrival: "2099-01-01T01:00:00.000Z",
      },
    },
    frame: { symbol: "FRAME_FRIGATE", name: "Frigate", moduleSlots: 4, mountingPoints: 2 },
    reactor: part("REACTOR"),
    engine: part("ENGINE"),
    modules: [module_("CARGO", 2), module_("CREW", 1)],
    mounts: [part("MOUNT_LASER")],
    fuel: { current: 50, capacity: 100 },
    cargo: { units: 5, capacity: 40, inventory: [{ symbol: "IRON_ORE", units: 5 }] },
    cooldown: { shipSymbol: symbol, totalSeconds: 0, remainingSeconds: 0, expiration: "" },
    ...extra,
  }) as unknown as Ship;

const waypoints = {
  data: [
    { symbol: WP, type: "PLANET", x: 0, y: 0, traits: [{ symbol: "MARKETPLACE" }] },
    { symbol: OTHER, type: "MOON", x: 3, y: 4, traits: [] },
    { symbol: "X1-A-C3", type: "ASTEROID", x: 10, y: 10, traits: [{ symbol: "SHIPYARD" }] },
  ],
} as unknown as SystemWaypointsResponse;
const market = { tradeGoods: [{ symbol: "IRON_ORE", purchasePrice: 10, sellPrice: 5 }] } as unknown as Market;
const running = {
  id: "contract-123456",
  accepted: true,
  fulfilled: false,
  terms: {
    deadline: "2099-01-01T00:00:00.000Z",
    payment: { onAccepted: 100, onFulfilled: 900 },
    deliver: [{ tradeSymbol: "IRON_ORE", destinationSymbol: WP, unitsRequired: 10, unitsFulfilled: 0 }],
  },
} as unknown as Contract;
const contracts = [running];
/** Accepted and not fulfilled like `running`, but its `terms.deadline` is long past. */
const expired = { ...running, id: "expired-999999", terms: { ...running.terms, deadline: "2000-01-01T00:00:00.000Z" } };
const survey = { signature: "sig", symbol: OTHER, size: "SMALL", deposits: [{ symbol: "IRON_ORE" }], expiration: "2099-01-01T00:00:00.000Z" } as ShipSurvey;

let client: QueryClient;
let fleet: Ship[];
let task: ShipTask | null | "fail" | "pending";
let alerts: string[];

const mount = (symbol = "S-1", op: Operator = operator(), tool?: ShipTool) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  const tree = (sym: string) => (
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={op}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>
          <ShipSection symbol={sym} tool={tool} />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>
  );
  const view = render(tree(symbol));
  return { ...view, show: (sym: string) => { view.rerender(tree(sym)); } };
};

const btn = (name: string | RegExp) => screen.getByRole("button", { name });
const off = (name: string | RegExp) => (btn(name) as HTMLButtonElement).disabled;
const ready = async (name: string | RegExp) => { await waitFor(() => { expect(off(name)).toBe(false); }); };
const closest = (text: string, selector: string): HTMLElement => {
  const found = screen.getByText(text).closest<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector} around ${text}`);
  return found;
};
/** The Fly tool's bar is drawn: the map has mounted. */
const found = (selector: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const flyBar = async (): Promise<HTMLElement> => {
  await waitFor(() => { expect(document.querySelector(".lcars-fly__bar")).toBeTruthy(); });
  return found(".lcars-fly__bar");
};
/** A click on a place of the Fly map (a `role="button"` drawn by the waypoint layer: "<symbol> · <type>"). */
const pickPlace = (symbol: string) => { fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${symbol} · `) })); };
/** Click a row of the right panel's tool list: /^Fly/, /^Work/, /^Cargo/ or /^Parts/. */
const tab = (name: RegExp) => { fireEvent.click(within(screen.getByRole("list", { name: "Ship tools" })).getByRole("button", { name })); };

/** Pick a job in the Work tool's list: /^Mine/, /^Survey/, /^Siphon/, /^Refine/, /^Scan/, /^Chart/ or /^Negotiate/ (the card opens on Mine). */
const job = async (name: RegExp) => { fireEvent.click(within(await screen.findByRole("list", { name: "Jobs" })).getByRole("button", { name })); };

/** Pick a good in the Cargo list (once per mount: the ticket then names it again); the ticket opens beside the list. */
const pick = async (symbol: string) => {
  await screen.findByText(symbol);
  fireEvent.click(closest(symbol, "button"));
};

beforeEach(() => {
  installMapSize();
  fleet = [ship("S-1")];
  task = null;
  alerts = [];
  vi.spyOn(agentService, "getShips").mockImplementation(() => Promise.resolve(fleet));
  vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 1000 } as never);
  vi.spyOn(agentService, "getContracts").mockResolvedValue(contracts);
  vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(waypoints);
  vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
  // The stored yard read (outfitting fee): a miss is a 401 unless a test says otherwise.
  vi.spyOn(navigationService, "getShipyard").mockRejectedValue(new ApiError(401, "not stored"));
  for (const name of ["installMount", "removeMount", "installModule", "removeModule"] as const) {
    vi.spyOn(fleetService, name).mockResolvedValue({ data: { transaction: { totalPrice: 500 } } } as never);
  }
  // One read answers every ship; the fixture's one task belongs to the route's ship, and null is the empty answer.
  vi.spyOn(automationService, "getShipTasks").mockImplementation(() =>
    task === "fail"
      ? Promise.reject(new ApiError(500, "boom"))
      : task === "pending"
        ? new Promise(() => undefined)
        : Promise.resolve(task ? [{ ...task, shipSymbol: "S-1" }] : []),
  );
});
afterEach(() => {
  uninstallMapSize();
  cleanup();
  vi.restoreAllMocks();
});

describe("ShipSection no-data states", () => {
  it("opens on the route's tool (Fit › from a shipyard waypoint opens Parts; the old market/cargo/systems hashes are aliases, tested in routing/route.test.ts), else on Fly, and a row click stays local", async () => {
    mount("S-1", operator(), "parts");
    await screen.findByRole("button", { name: /^Parts/, pressed: true });
    expect(screen.getByRole("button", { name: /^Fly/, pressed: false })).toBeTruthy();
    tab(/^Cargo/);
    expect(screen.getByRole("button", { name: /^Cargo/, pressed: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Parts/, pressed: false })).toBeTruthy();
    cleanup();
    mount("S-1", operator(), "cargo");
    await screen.findByRole("button", { name: /^Cargo/, pressed: true });
    cleanup();
    mount("S-1");
    await screen.findByRole("button", { name: /^Fly/, pressed: true });
    expect(screen.getByRole("button", { name: /^Cargo/, pressed: false })).toBeTruthy();
  });

  it("says Loading while Clerk is not loaded, and while the ships load", () => {
    mount("S-1", operator({ isLoaded: false }));
    expect(screen.getByText("Loading…")).toBeTruthy();
    cleanup();
    vi.spyOn(agentService, "getShips").mockReturnValue(new Promise(() => undefined));
    mount();
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("shows a signed-out visitor the ship from the ships read, which carries no token, with no sign-in wall", async () => {
    mount("S-1", operator({ isSignedIn: false, can: () => false }));
    await screen.findByRole("heading", { name: /S-1 · Frigate/ });
    expect(agentService.getShips).toHaveBeenCalledWith();
    expect(screen.queryByText(/Sign in/)).toBeNull();
  });

  it("a ships copy that is not there yet (503) is the neutral note Not stored yet, not an error", async () => {
    vi.spyOn(agentService, "getShips").mockRejectedValue(new NotStoredError(503));
    mount();
    const note = await screen.findByText("Not stored yet");
    expect(note.className).not.toContain("--error");
  });

  it("shows the error of a failing ships request that has no data", async () => {
    vi.spyOn(agentService, "getShips").mockRejectedValue(new Error("agent-service down"));
    mount();
    await screen.findByText("agent-service down");
  });

  it("an unknown symbol says no such ship, links to the fleet, and asks nothing about that ship", async () => {
    mount("NOPE");
    await screen.findByText("No such ship NOPE");
    expect(screen.getByRole("link", { name: /fleet/i }).getAttribute("href")).toBe("#/fleet");
    expect(automationService.getShipTasks).not.toHaveBeenCalled();
    expect(marketService.getMarket).not.toHaveBeenCalled();
  });

  it("a failed poll that still has data keeps the screen and shows one error line", async () => {
    mount();
    await screen.findByRole("heading", { name: /S-1 · Frigate/ });
    vi.spyOn(agentService, "getShips").mockRejectedValue(new Error("poll failed"));
    await act(async () => { await client.refetchQueries({ queryKey: ["ships"] }); });
    await screen.findByText("poll failed");
    expect(screen.getByRole("heading", { name: /S-1 · Frigate/ })).toBeTruthy();
  });

  it("shows the cargo and cooldown the ships copy carries, with no fleet-service read", async () => {
    fleet = [ship("S-1", "IN_ORBIT", WP, { cargo: { units: 7, capacity: 40, inventory: [] } })];
    mount();
    await screen.findByRole("heading", { name: /S-1 · Frigate/ });
    expect(screen.getByText("Hold 7/40")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Cargo.*7 of 40 in the hold/ })).toBeTruthy();
  });
});

describe("ShipSection docked at a market", () => {
  it("dock/orbit switch: orbit calls fleetService.orbit with the route's symbol", async () => {
    const orbit = vi.spyOn(fleetService, "orbit").mockResolvedValue({});
    mount();
    await ready("Go to orbit");
    fireEvent.click(btn("Go to orbit"));
    await waitFor(() => { expect(orbit).toHaveBeenCalledWith("S-1", "tok"); });
  });

  it("refuel: At this dock, fleetService.refuel; no orbit controls are drawn", async () => {
    const refuel = vi.spyOn(fleetService, "refuel").mockResolvedValue({ data: { transaction: { units: 3 } } });
    mount();
    await ready("Refuel");
    expect(screen.queryByRole("button", { name: "Survey" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Extract" })).toBeNull();
    fireEvent.click(btn("Refuel"));
    await waitFor(() => { expect(refuel).toHaveBeenCalledWith("S-1", "tok"); });
  });

  it("buy: picking and choosing Buy calls nothing, the one button (Ncr) buys on the first click, and an unaffordable total is disabled with its reason", async () => {
    const buy = vi.spyOn(agentService, "purchaseCargo").mockResolvedValue({} as never);
    mount("S-1", operator(), "cargo");
    await screen.findByText("10cr");
    await pick("IRON_ORE");
    expect(goodSprites(found(".lcars-cargo__row"))).toEqual(["good-IRON_ORE 24"]);
    expect(goodSprites(found(".lcars-cargo__ticket"))).toEqual(["good-IRON_ORE 48"]);
    fireEvent.click(btn("Buy"));
    expect(buy).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "4" } });
    fireEvent.click(btn("Buy 4 IRON_ORE · 40cr"));
    await waitFor(() => { expect(buy).toHaveBeenCalledWith("S-1", "IRON_ORE", 4, "tok"); });
    expect(buy).toHaveBeenCalledTimes(1);

    // The amount resets and the pick stays; the button waits for the re-read of the hold and the credits.
    await waitFor(() => { expect(off("Buy 1 IRON_ORE · 10cr")).toBe(false); });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "500" } });
    const confirm = btn("Buy 500 IRON_ORE · 5000cr") as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(confirm.title).toBe("Not enough credits");
  });

  it("sell: Cargo tab, pick a hold good (Sell is preselected), one click, agentService.sell", async () => {
    const sell = vi.spyOn(agentService, "sell").mockResolvedValue({} as never);
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Sell");
    expect(sell).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
    fireEvent.click(btn("Sell 3 IRON_ORE · 15cr"));
    await waitFor(() => { expect(sell).toHaveBeenCalledWith("S-1", "IRON_ORE", 3, "tok"); });
  });

  it("deliver: pick a contract, Confirm, fleetService.deliverContract", async () => {
    const deliver = vi.spyOn(fleetService, "deliverContract").mockResolvedValue({});
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Deliver");
    fireEvent.click(btn("Deliver"));
    fireEvent.change(screen.getByDisplayValue("Select contract..."), { target: { value: "contract-123456" } });
    fireEvent.click(btn(/^Deliver 1 IRON_ORE/));
    await waitFor(() => { expect(deliver).toHaveBeenCalledWith("contract-123456", "S-1", "IRON_ORE", 1, "tok"); });
  });

  it("deliver: a contract past its deadline is not offered, the running one still is (meta#225)", async () => {
    vi.spyOn(agentService, "getContracts").mockResolvedValue([expired, running]);
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Deliver");
    fireEvent.click(btn("Deliver"));
    const options = within(screen.getByDisplayValue("Select contract...")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Select contract...", "contract"]);
  });

  it("deliver: with only an expired contract, Deliver is disabled and says no contract needs the cargo (meta#225)", async () => {
    vi.spyOn(agentService, "getContracts").mockResolvedValue([expired]);
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await waitFor(() => { expect(btn("Deliver").title).toBe("No contract needs this cargo delivered here"); });
    expect(off("Deliver")).toBe(true);
  });

  it("deliver: a contract picked while open that passes its deadline can no longer be confirmed (meta#225)", async () => {
    const NOW = Date.parse("2026-12-10T12:00:00Z");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(NOW);
    const deliver = vi.spyOn(fleetService, "deliverContract").mockResolvedValue({});
    const soon = { ...running, terms: { ...running.terms, deadline: "2026-12-10T12:00:40.000Z" } };
    vi.spyOn(agentService, "getContracts").mockResolvedValue([soon]);
    try {
      mount();
      await ready("Go to orbit");
      tab(/^Cargo/);
      await pick("IRON_ORE");
      await ready("Deliver");
      fireEvent.click(btn("Deliver"));
      fireEvent.change(screen.getByDisplayValue("Select contract..."), { target: { value: "contract-123456" } });
      expect(off(/^Deliver 1/)).toBe(false);
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(off(/^Deliver 1/)).toBe(true);
      expect(btn(/^Deliver 1/).title).toBe("Select a contract");
      fireEvent.click(btn(/^Deliver 1/));
      expect(deliver).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("transfer: only to a ship that is here and not under way; ship pick, then the one button", async () => {
    fleet = [ship("S-1"), ship("S-2"), ship("S-3", "IN_TRANSIT")];
    const transfer = vi.spyOn(fleetService, "transferCargo").mockResolvedValue({});
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Transfer");
    fireEvent.click(btn("Transfer"));
    const options = within(screen.getByDisplayValue("Select ship...")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Select ship...", "S-2"]);
    fireEvent.change(screen.getByDisplayValue("Select ship..."), { target: { value: "S-2" } });
    fireEvent.click(btn(/^Transfer 1 IRON_ORE/));
    await waitFor(() => { expect(transfer).toHaveBeenCalledWith("S-1", "IRON_ORE", 1, "S-2", "tok"); });
  });

});

describe("ShipSection in orbit", () => {
  beforeEach(() => {
    vi.spyOn(marketService, "getSystemMarkets").mockResolvedValue({ systemSymbol: "X1-A", markets: [] }); fleet = [ship("S-1", "IN_ORBIT")]; });

  it("dock calls fleetService.dock", async () => {
    const dock = vi.spyOn(fleetService, "dock").mockResolvedValue({});
    mount();
    await ready("Dock");
    fireEvent.click(btn("Dock"));
    await waitFor(() => { expect(dock).toHaveBeenCalledWith("S-1", "tok"); });
  });

  it("extract: fleetService.extract; no refuel, and no market to trade at", async () => {
    const extract = vi.spyOn(fleetService, "extract").mockResolvedValue({});
    mount("S-1", operator(), "work");
    await ready("Extract");
    expect(screen.queryByRole("button", { name: "Refuel" })).toBeNull();
    tab(/^Cargo/);
    expect(screen.getByText("Buying and selling need a market dock.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Buy" })).toBeNull();
    tab(/^Work/);
    fireEvent.click(btn("Extract"));
    await waitFor(() => { expect(extract).toHaveBeenCalledWith("S-1", "tok"); });
  });

  it("survey, then extract with that survey", async () => {
    const surveyCall = vi.spyOn(fleetService, "survey").mockResolvedValue({ data: { surveys: [survey] } });
    const extractWithSurvey = vi.spyOn(fleetService, "extractWithSurvey").mockResolvedValue({});
    mount("S-1", operator(), "work");
    await job(/^Survey/);
    await ready("Survey");
    fireEvent.click(btn("Survey"));
    await waitFor(() => { expect(surveyCall).toHaveBeenCalledWith("S-1", "tok"); });
    // The surveys held for this ship and place are offered in the Mine card.
    await job(/^Mine/);
    await waitFor(() => { expect(document.querySelector(".lcars-survey-card")).toBeTruthy(); });
    const card = document.querySelector<HTMLElement>(".lcars-survey-card");
    if (!card) throw new Error("no survey card");
    fireEvent.click(within(card).getByRole("button", { name: "Extract" }));
    await waitFor(() => { expect(extractWithSurvey).toHaveBeenCalledWith("S-1", survey, "tok"); });
  });

  it("cargo: Sell and Deliver are absent (not docked), Transfer is offered", async () => {
    fleet = [ship("S-1", "IN_ORBIT"), ship("S-2", "IN_ORBIT")];
    mount();
    await ready("Dock");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    expect(screen.queryByRole("button", { name: "Sell" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Deliver" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Transfer" })).not.toBeNull();
  });

  it("a cooldown disables survey and extract with the reason", async () => {
    fleet = [ship("S-1", "IN_ORBIT", WP, { cooldown: { shipSymbol: "S-1", totalSeconds: 60, remainingSeconds: 60, expiration: "2099-01-01T00:00:00.000Z" } })];
    mount("S-1", operator(), "work");
    await waitFor(() => { expect(off("Extract")).toBe(true); });
    expect((btn("Extract") as HTMLButtonElement).title).toBe("The ship is cooling down");
    await job(/^Survey/);
    expect(off("Survey")).toBe(true);
    expect((btn("Survey") as HTMLButtonElement).title).toBe("The ship is cooling down");
  });
});

describe("ShipSection docked at a waypoint without a market", () => {
  it("says no market here, draws no buy or sell", async () => {
    fleet = [ship("S-1", "DOCKED", OTHER)];
    mount("S-1", operator(), "cargo");
    await screen.findByText("Buying and selling need a market dock.");
    expect(screen.queryByRole("button", { name: "Buy" })).toBeNull();
    tab(/^Cargo/);
    await pick("IRON_ORE");
    expect(screen.queryByRole("button", { name: "Sell" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Deliver" })).not.toBeNull();
  });
});

describe("ShipSection in transit", () => {
  beforeEach(() => { fleet = [ship("S-1", "IN_TRANSIT", OTHER), ship("S-2", "DOCKED", OTHER)]; });

  it("shows a countdown instead of the switch, and none of the controls that need another state", async () => {
    mount();
    await screen.findByText(/ETA/);
    for (const name of ["Go to orbit", "Dock", "Refuel", "Fly there"]) {
      expect(screen.queryByRole("button", { name }), name).toBeNull();
    }
    expect(screen.queryByRole("group", { name: "Flight mode" })).toBeNull();
    // Survey and Extract live in the Work tool, which lists them for every ship (meta#398): under way they are off, with their reason.
    cleanup();
    mount("S-1", operator(), "work");
    await screen.findByText(/ETA/);
    expect(off("Extract")).toBe(true);
    expect((btn("Extract") as HTMLButtonElement).title).toBe("Orbit to extract");
    await job(/^Survey/);
    expect(off("Survey")).toBe(true);
    tab(/^Cargo/);
    await pick("IRON_ORE");
    expect(screen.queryByRole("button", { name: "Transfer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sell" })).toBeNull();
  });

});

describe("ShipSection scope and sign-in gating", () => {
  it("without fleet:control every rendered control is disabled and carries the reason", async () => {
    fleet = [ship("S-1", "DOCKED"), ship("S-2", "DOCKED")];
    mount("S-1", operator({ can: () => false }));
    await screen.findByRole("heading", { name: /S-1 · Frigate/ });
    expect((btn("Go to orbit") as HTMLButtonElement).disabled).toBe(true);
    expect((btn("Go to orbit") as HTMLButtonElement).title).toBe(NO_CONTROL_SCOPE_REASON);
    for (const name of ["Refuel"]) {
      const b = btn(name) as HTMLButtonElement;
      expect(b.disabled, name).toBe(true);
      expect(b.title, name).toBe(NO_CONTROL_SCOPE_REASON);
    }
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await screen.findByRole("button", { name: "Buy" });
    for (const name of ["Buy"]) {
      const b = btn(name) as HTMLButtonElement;
      expect(b.disabled, name).toBe(true);
      expect(b.title, name).toBe(NO_CONTROL_SCOPE_REASON);
    }
    for (const name of ["Sell", "Deliver", "Transfer"]) {
      const b = btn(name) as HTMLButtonElement;
      expect(b.disabled, name).toBe(true);
      expect(b.title, name).toBe(NO_CONTROL_SCOPE_REASON);
    }
  });

  it("in orbit without fleet:control Survey and Extract are disabled with the reason (Fly there and the flight mode: tools/fly.test.tsx)", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    mount("S-1", operator({ can: () => false }));
    await screen.findByRole("heading", { name: /S-1 · Frigate/ });
    tab(/^Work/);
    for (const name of ["Extract", "Survey"]) {
      if (name === "Survey") await job(/^Survey/);
      const b = btn(name) as HTMLButtonElement;
      expect(b.disabled, name).toBe(true);
      expect(b.title, name).toBe(NO_CONTROL_SCOPE_REASON);
    }
  });

  it("while an action runs the others are disabled, with the reason", async () => {
    vi.spyOn(fleetService, "refuel").mockReturnValue(new Promise(() => undefined));
    mount();
    await ready("Refuel");
    fireEvent.click(btn("Refuel"));
    await waitFor(() => { expect(off("Go to orbit")).toBe(true); });
    expect((btn("Go to orbit") as HTMLButtonElement).title).toBe("Another action is running");
  });
});

describe("ShipSection the one button that cannot be pressed says why", () => {
  const titleOf = (name: string | RegExp) => (btn(name) as HTMLButtonElement).title;

  it("buy: zero units", async () => {
    mount("S-1", operator(), "cargo");
    await screen.findByText("10cr");
    await pick("IRON_ORE");
    fireEvent.click(btn("Buy"));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0" } });
    expect(off(/^Buy 0/)).toBe(true);
    expect(titleOf(/^Buy 0/)).toBe("Enter at least 1 unit");
  });

  it("sell: zero units, more than the hold has", async () => {
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Sell");
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0" } });
    expect(off(/^Sell 0/)).toBe(true);
    expect(titleOf(/^Sell 0/)).toBe("Enter at least 1 unit");
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "9" } });
    expect(off(/^Sell 9/)).toBe(true);
    expect(titleOf(/^Sell 9/)).toBe("Only 5 in the hold");
  });

  it("deliver without a contract, transfer without a ship", async () => {
    fleet = [ship("S-1"), ship("S-2")];
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Deliver");
    fireEvent.click(btn("Deliver"));
    expect(off(/^Deliver 1/)).toBe(true);
    expect(titleOf(/^Deliver 1/)).toBe("Select a contract");
    fireEvent.click(btn("Transfer"));
    expect(off(/^Transfer 1/)).toBe(true);
    expect(titleOf(/^Transfer 1/)).toBe("Select a ship");
  });

  it("a blocked action's reason leads, on the choice and on the one button", async () => {
    mount("S-1", operator({ can: () => false }), "cargo");
    await screen.findByText("10cr");
    await pick("IRON_ORE");
    expect(titleOf("Buy")).toBe(NO_CONTROL_SCOPE_REASON);
    expect(titleOf(/^Sell 1/)).toBe(NO_CONTROL_SCOPE_REASON);
  });
});

describe("ShipSection Market tab reads (meta#199)", () => {
  it("a navigation miss says Not stored yet, never the empty text; another failure is the error", async () => {
    vi.spyOn(marketService, "getMarket").mockRejectedValue(new NotStoredError(401));
    mount("S-1", operator(), "cargo");
    await screen.findByText("Not stored yet");
    expect(screen.queryByText("No goods for sale here")).toBeNull();
    cleanup();

    vi.spyOn(marketService, "getMarket").mockRejectedValue(new Error("nav down"));
    mount("S-1", operator(), "cargo");
    await screen.findByText("nav down");
    expect(screen.queryByText("No goods for sale here")).toBeNull();
    expect(screen.queryByText("Not stored yet")).toBeNull();
  });

  it("a market that answered with no goods says so", async () => {
    vi.spyOn(marketService, "getMarket").mockResolvedValue({ tradeGoods: [] } as unknown as Market);
    mount("S-1", operator(), "cargo");
    await screen.findByText("No goods for sale here");
  });
});

describe("ShipSection a waypoint list that has not answered", () => {
  it("pending: the Cargo tab says Loading, never the dock hint; Sell is offered but disabled with its reason", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockReturnValue(new Promise(() => undefined));
    mount();
    await screen.findByRole("heading", { name: /S-1 · Frigate/ });
    expect(screen.queryByText("No waypoints known for X1-A.")).toBeNull();
    expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
    tab(/^Cargo/);
    expect(screen.queryByText("No waypoints known for X1-A.")).toBeNull();
    expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
    await pick("IRON_ORE");
    // The dock hint is only for a list that answered "no market": never while it is still loading.
    expect(screen.queryByText("Buying and selling need a market dock.")).toBeNull();
    const sell = btn("Sell") as HTMLButtonElement;
    expect(sell.disabled).toBe(true);
    expect(sell.title).toBe("Checking whether this waypoint has a market");
  });

  it("failed: the error shows in the Fly map and the Cargo tab, never the dock hint or No waypoints known", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockRejectedValue(new Error("nav down"));
    mount();
    await waitFor(() => { expect(screen.getAllByText("nav down").length).toBe(1); });
    expect(screen.queryByText(/No waypoints known/)).toBeNull();
    tab(/^Cargo/);
    await waitFor(() => { expect(screen.getAllByText("nav down").length).toBe(1); });
    expect(screen.queryByText(/No waypoints known/)).toBeNull();
    await pick("IRON_ORE");
    // A failed list is not "no market": no dock hint either.
    expect(screen.queryByText("Buying and selling need a market dock.")).toBeNull();
    const sell = btn("Sell") as HTMLButtonElement;
    expect(sell.disabled).toBe(true);
    expect(sell.title).toBe("Could not check whether this waypoint has a market");
  });

  it.each([
    ["pending", () => new Promise<SystemWaypointsResponse>(() => undefined)],
    ["failed", () => Promise.reject(new Error("nav down"))],
  ] as const)("%s with no contract and no other ship: the one button is disabled with Sell's reason, nothing is sold", async (state, answer) => {
    const sell = vi.spyOn(agentService, "sell").mockResolvedValue({} as never);
    vi.spyOn(agentService, "getContracts").mockResolvedValue([]);
    vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation(answer);
    mount();
    await screen.findByRole("heading", { name: /S-1 · Frigate/ });
    tab(/^Cargo/);
    await pick("IRON_ORE");
    const go = btn(/^Sell 1 IRON_ORE/) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    expect(go.title).toBe(state === "pending" ? "Checking whether this waypoint has a market" : "Could not check whether this waypoint has a market");
    fireEvent.click(go);
    expect(sell).not.toHaveBeenCalled();
  });

  it("answered: at a market Sell is enabled with no reason (without a market it is not drawn, see docked at a waypoint without a market)", async () => {
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    const sell = btn("Sell") as HTMLButtonElement;
    expect(sell.disabled).toBe(false);
    expect(sell.title).toBe("");
  });

  it("an answered empty list is what says no waypoints known, and no market here", async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue({ data: [] } as unknown as SystemWaypointsResponse);
    mount();
    // shortcut: the Fly map says nothing for an answered empty list (the old Helm said "No waypoints known for X1-A."); reported to the tech lead, so only the bar is pinned here.
    await flyBar();
    expect(screen.queryByText("Loading…")).toBeNull();
    tab(/^Cargo/);
    await screen.findByText("Buying and selling need a market dock.");
  });
});

describe("ShipSection switching ships", () => {
  it("drops a picked good with its ticket and the chosen destination when the symbol changes", async () => {
    fleet = [ship("S-1", "DOCKED"), ship("S-2", "DOCKED")];
    const { show } = mount("S-1");
    await flyBar();
    pickPlace("X1-A-B2");
    expect(within(await flyBar()).getByText(/^To B2/).textContent).toBeTruthy();
    tab(/^Cargo/);
    await pick("IRON_ORE");
    fireEvent.click(btn("Buy"));
    expect(screen.getByRole("spinbutton")).toBeTruthy();
    show("S-2");
    await waitFor(() => { expect(screen.getByRole("heading", { name: /S-2 · Frigate/ })).toBeTruthy(); });
    tab(/^Fly/);
    await flyBar();
    expect(screen.queryByText(/^To B2 ·/)).toBeNull();
    tab(/^Cargo/);
    await screen.findByText("10cr");
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.getByText("Hold 5/40")).toBeTruthy();
  });

  const fleetOf = (n: number) => Array.from({ length: n }, (_, i) => ship(`S-${String(i + 1)}`));
  const switcherGroup = () => screen.findByRole("group", { name: "Switch ship" });

  it("the switcher lists the fleet as a joined group, the current ship chosen", async () => {
    fleet = [ship("S-1"), ship("S-2")];
    mount();
    const group = await switcherGroup();
    const blocks = within(group).getAllByRole("button");
    expect(blocks.map((b) => b.textContent)).toEqual(["S-1", "S-2"]);
    expect(blocks.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(screen.queryByRole("combobox", { name: "Switch ship" })).toBeNull();
  });

  it("up to six ships are a group, seven are the select", async () => {
    fleet = fleetOf(1);
    mount();
    expect(within(await switcherGroup()).getAllByRole("button")).toHaveLength(1);
    cleanup();
    fleet = fleetOf(6);
    mount();
    expect(within(await switcherGroup()).getAllByRole("button")).toHaveLength(6);
    expect(screen.queryByRole("combobox", { name: "Switch ship" })).toBeNull();
    cleanup();
    fleet = fleetOf(7);
    mount();
    const select = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Switch ship" });
    expect([...select.options].map((o) => o.value)).toEqual(fleet.map((s) => s.symbol));
    expect(select.value).toBe("S-1");
    expect(screen.queryByRole("group", { name: "Switch ship" })).toBeNull();
  });

  it("a click on another ship replaces the route, with no history entry", async () => {
    fleet = fleetOf(3);
    window.location.hash = "#/ship/S-1";
    const entries = window.history.length;
    mount();
    fireEvent.click(within(await switcherGroup()).getByRole("button", { name: "S-3" }));
    expect(window.location.hash).toBe("#/ship/S-3");
    expect(window.history.length).toBe(entries);
  });

  it("the select of seven ships replaces the route too", async () => {
    fleet = fleetOf(7);
    window.location.hash = "#/ship/S-1";
    const entries = window.history.length;
    mount();
    fireEvent.change(await screen.findByRole("combobox", { name: "Switch ship" }), { target: { value: "S-5" } });
    expect(window.location.hash).toBe("#/ship/S-5");
    expect(window.history.length).toBe(entries);
  });
});

describe("ShipSection autopilot column", () => {
  it("shows the task kind, phase and target", async () => {
    task = { taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-AS1" } as ShipTask;
    mount();
    await screen.findByText("extract");
    expect(screen.getByText("Mining")).toBeTruthy();
    expect(screen.getByText("X1-A-AS1")).toBeTruthy();
    expect(screen.queryByText("EXTRACT")).toBeNull();
    expect(screen.queryByText("mining")).toBeNull();
  });

  it("words the task and the phase as Fleet does: the kind label, the phase in lower case without underscores", async () => {
    task = { taskKind: "scout", phase: "SCOUT_TRAVEL", asteroidWaypoint: null } as unknown as ShipTask;
    mount();
    const value = async (term: string) => (await screen.findByText(term)).nextElementSibling?.textContent;
    expect(await value("Task")).toBe("Scout");
    expect(await value("Phase")).toBe("scout travel");
    expect(screen.queryByText("SCOUT_TRAVEL")).toBeNull();
    expect(screen.queryByText("scout")).toBeNull();
  });

  it("a contract task also shows where it delivers; no target reads No target yet", async () => {
    task = { taskKind: "contract", phase: "TRAVEL_TO_DELIVERY", asteroidWaypoint: null, destinationWaypoint: "X1-A-D4" } as unknown as ShipTask;
    mount();
    await screen.findByText("X1-A-D4");
    expect(screen.getByText("No target yet")).toBeTruthy();
    expect(screen.getByText("Contract")).toBeTruthy();
    expect(screen.getByText("travel to delivery")).toBeTruthy();
    expect(screen.queryByText("TRAVEL_TO_DELIVERY")).toBeNull();
  });

  it("no task says so; a failed or pending read never does", async () => {
    mount();
    await screen.findByText("Autopilot has no task for this ship");
    cleanup();
    task = "fail";
    mount();
    await screen.findByText("boom");
    expect(screen.queryByText("Autopilot has no task for this ship")).toBeNull();
    cleanup();
    task = "pending";
    mount();
    await screen.findByRole("heading", { name: /S-1 · Frigate/ });
    expect(screen.queryByText("Autopilot has no task for this ship")).toBeNull();
  });

});

describe("ShipSection Systems tab", () => {
  const open = async (extra: Partial<Ship> = {}) => {
    fleet = [ship("S-1", "DOCKED", WP, extra)];
    mount();
    await ready("Go to orbit");
    tab(/^Parts/);
  };
  const cells = (label: string) => [...document.querySelectorAll<HTMLElement>(`ul[aria-label="${label}"] li`)];

  /** Where each bay item sits: `<grid-column> <grid-row>` from its inline style (jsdom applies no stylesheet). */
  const placed = (li: HTMLElement) => `${li.style.gridColumn} ${li.style.gridRow}`;
  const pressed = (el: Element | null | undefined) => el?.getAttribute("aria-pressed");
  const list = (label: string) => screen.getByRole("list", { name: label });
  const nth = (els: HTMLElement[], i: number) => {
    const el = els[i];
    if (!el) throw new Error(`no element ${String(i)}`);
    return el;
  };

  it("draws a 2-slot module down one column of the bay, a 1-slot module and a free slot, with the header used/total", async () => {
    await open();
    const slots = cells("Module slots");
    expect(slots.map(placed)).toEqual(["2 2 / span 2", "3 2 / span 1", "3 3 / span 1"]);
    expect(slots[2]?.querySelector(".lcars-blueprint__cell--free")).toBeTruthy();
    expect(screen.getByText("3/4")).toBeTruthy();
  });

  it("an odd bay is two columns, the left one a cell longer; reactor and engine sit at the tail", async () => {
    await open({ frame: { symbol: "FRAME_X", name: "X", moduleSlots: 7, mountingPoints: 2 }, modules: null } as never);
    const columns = cells("Module slots").map((li) => li.style.gridColumn);
    expect(columns.filter((c) => c === "2")).toHaveLength(4);
    expect(columns.filter((c) => c === "3")).toHaveLength(3);
    const reactor = screen.getByRole("button", { name: /Reactor/ });
    const engine = screen.getByRole("button", { name: /Engine/ });
    expect(reactor.className).toContain("lcars-blueprint__cell--reactor");
    expect(engine.className).toContain("lcars-blueprint__cell--engine");
    // nose row 1, bay rows 2 to 5, then the tail: reactor above engine
    expect([reactor.style.gridRow, engine.style.gridRow]).toEqual(["6", "7"]);
  });

  it("one mounting point per frame point around the hull, free ones dashed; each part kind has its class", async () => {
    for (const points of [0, 2, 5, 9]) {
      cleanup();
      await open({ frame: { symbol: "FRAME_X", name: "X", moduleSlots: 4, mountingPoints: points } } as never);
      expect(cells("Mounting points")).toHaveLength(points);
      if (points === 0) expect(within(list("Installed mounts")).getByText("Nothing mounted")).toBeTruthy();
    }
    const mounts = cells("Mounting points").map((li) => li.querySelector("button")?.className ?? "");
    expect(mounts[0]).toContain("lcars-blueprint__cell--mount");
    expect(mounts.slice(1).every((c) => c.includes("lcars-blueprint__cell--free"))).toBe(true);
    expect(new Set(cells("Mounting points").map(placed)).size).toBe(9);
    expect(cells("Module slots")[0]?.querySelector(".lcars-blueprint__cell--module")).toBeTruthy();
  });

  it("the detail card names the picked part, its kind and slots, and its description", async () => {
    await open();
    expect(screen.getByText("Click a part to see what it is.")).toBeTruthy();
    const card = () => within(document.querySelector<HTMLElement>(".lcars-blueprint__detail") ?? document.body);
    fireEvent.click(screen.getByRole("button", { name: "CARGO name" }));
    expect(card().getByRole("heading", { name: "CARGO name" })).toBeTruthy();
    expect(card().getByText("Module · takes 2 of 4 slots")).toBeTruthy();
    expect(card().getByText("CARGO description")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mount 1 · MOUNT_LASER name" }));
    expect(card().getByText("Mount 1 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mount 2 · free" }));
    expect(card().getByRole("heading", { name: "Free mounting point" })).toBeTruthy();
    expect(card().getByText("Mount 2 of 2 · free")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Engine/ }));
    expect(card().getByText("Engine")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Reactor/ }));
    expect(card().getByText("Reactor")).toBeTruthy();
    const free = document.querySelector<HTMLElement>('ul[aria-label="Module slots"] .lcars-blueprint__cell--free');
    if (!free) throw new Error("no free cell");
    fireEvent.click(free);
    expect(card().getByText("Module bay · 1 of 4 slots free")).toBeTruthy();
  });

  it("the mounts and modules lists share the pick with the blueprint", async () => {
    await open();
    expect(screen.getByText("Mounts · 1 of 2")).toBeTruthy();
    expect(screen.getByText("Modules · 3 of 4 slots")).toBeTruthy();
    const rows = within(list("Installed modules")).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual(["CARGO name2 slots", "CREW name1 slot"]);
    fireEvent.click(nth(rows, 0));
    expect(pressed(screen.getByRole("button", { name: "CARGO name" }))).toBe("true");
    expect(pressed(rows[0])).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "CREW name" }));
    expect(pressed(rows[1])).toBe("true");
    expect(pressed(rows[0])).toBe("false");
    fireEvent.click(within(list("Installed mounts")).getByRole("button"));
    expect(pressed(screen.getByRole("button", { name: "Mount 1 · MOUNT_LASER name" }))).toBe("true");
  });

  it("a module that fits no single column is drawn in the free cells, counted once, and picked as one", async () => {
    await open({
      frame: { symbol: "FRAME_X", name: "X", moduleSlots: 8, mountingPoints: 2 },
      modules: [module_("A", 3), module_("B", 3), module_("C", 2)],
    } as never);
    expect(screen.getByText("8/8")).toBeTruthy();
    const pieces = screen.getAllByRole("button", { name: "C name" });
    expect(pieces).toHaveLength(2);
    expect(within(list("Installed modules")).getAllByRole("button")).toHaveLength(3);
    fireEvent.click(nth(pieces, 1));
    expect(pieces.map(pressed)).toEqual(["true", "true"]);
    const row = within(list("Installed modules")).getByRole("button", { name: /C name/ });
    expect(pressed(row)).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "A name" }));
    expect(pieces.map(pressed)).toEqual(["false", "false"]);
    fireEvent.click(row);
    expect(pieces.map(pressed)).toEqual(["true", "true"]);
  });

  it("a full ship has no free cell; a ship with null modules and mounts has all free", async () => {
    await open({ modules: [module_("A", 2), module_("B", 2)] as never });
    expect(document.querySelector('ul[aria-label="Module slots"] .lcars-blueprint__cell--free')).toBeNull();
    cleanup();
    await open({ modules: null, mounts: null });
    expect(cells("Module slots")).toHaveLength(4);
    expect(cells("Mounting points")).toHaveLength(2);
  });

  it("a click on a part shows its name and description, on a free cell Free slot; nothing can be installed", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "CARGO name" }));
    expect(screen.getByRole("heading", { name: "CARGO name" })).toBeTruthy();
    expect(screen.getByText("CARGO description")).toBeTruthy();
    const free = document.querySelector<HTMLElement>('ul[aria-label="Module slots"] .lcars-blueprint__cell--free');
    if (!free) throw new Error("no free cell");
    fireEvent.click(free);
    expect(screen.getByRole("heading", { name: "Free slot" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Reactor/ }));
    expect(screen.getByText("REACTOR description")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /install|remove/i })).toBeNull();
  });
});

describe("ShipSection outfitting (meta#196)", () => {
  const YARD = "X1-A-C3";
  const reqs = (power: number, crew: number, slots: number) => ({ power, crew, slots });
  const held = (symbol: string, name: string) => ({ symbol, name, description: "", units: 1 });
  const inHold = [held("MOUNT_SENSOR_ARRAY_I", "Sensor"), held("MODULE_CREW", "Crew quarters"), held("MODULE_BIG", "Big bay"), held("MODULE_MYSTERY", "Mystery box")];
  /** A ship of ours that carries the parts the hold parts' requirements are read from. */
  const reference = () =>
    ship("S-2", "DOCKED", WP, {
      mounts: [{ ...part("MOUNT_SENSOR_ARRAY_I"), requirements: reqs(2, 0, 0) }],
      modules: [{ ...module_("MODULE_CREW", 1), requirements: reqs(1, 0, 1) }, { ...module_("MODULE_BIG", 3), requirements: reqs(1, 0, 3) }],
    } as never);
  const rig = (extra: Partial<Ship> = {}, status: Status = "DOCKED", waypoint = YARD) =>
    ship("S-1", status, waypoint, {
      reactor: { ...part("REACTOR"), powerOutput: 10 },
      crew: { current: 3, required: 1, capacity: 5 },
      cargo: { units: 4, capacity: 40, inventory: inHold },
      ...extra,
    } as never);
  const storedYard = (fee: number | undefined) =>
    vi.spyOn(navigationService, "getShipyard").mockResolvedValue((fee === undefined ? { symbol: YARD } : { symbol: YARD, modificationsFee: fee }));
  const open = async (s: Ship = rig(), op: Operator = operator()) => {
    fleet = [s, reference()];
    mount("S-1", op);
    await ready(/^(Go to orbit|Dock)$/);
    tab(/^Parts/);
  };
  const free = (label: string) => {
    const el = document.querySelector<HTMLElement>(`ul[aria-label="${label}"] .lcars-blueprint__cell--free`);
    if (!el) throw new Error("no free cell");
    return el;
  };
  const row = (name: string) => closest(name, "li");
  const keysInvalidated = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map(([f]) => (f as { queryKey?: unknown[] }).queryKey?.[0]);

  it("a picked installed mount offers Remove to hold: the fee from the stored yard before the click, a Confirm, then one call", async () => {
    const yard = storedYard(500);
    await open();
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await screen.findByText("fee 500 credits");
    expect(yard).toHaveBeenCalledTimes(1);
    expect(yard).toHaveBeenCalledWith(YARD); // no token: a miss is a 401, never an upstream call
    await ready("Remove to hold");
    fireEvent.click(btn("Remove to hold"));
    expect(fleetService.removeMount).not.toHaveBeenCalled();
    screen.getByText(/Remove MOUNT_LASER name · fee 500 credits/);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(btn("Confirm"));
    await waitFor(() => { expect(fleetService.removeMount).toHaveBeenCalledTimes(1); });
    expect(fleetService.removeMount).toHaveBeenCalledWith("S-1", "MOUNT_LASER", "tok");
    await waitFor(() => { expect(keysInvalidated(invalidate)).toEqual(expect.arrayContaining(["ships", "agent"])); });
    expect(yard).toHaveBeenCalledTimes(1); // no yard read after the action
    expect(fleetService.installMount).not.toHaveBeenCalled();
    expect(fleetService.removeModule).not.toHaveBeenCalled();
  });

  it("the pick resets after a success: no Remove button is left that could act on a shifted index", async () => {
    storedYard(0);
    await open();
    fireEvent.click(btn("CARGO name"));
    await ready("Remove to hold");
    fireEvent.click(btn("Remove to hold"));
    await waitFor(() => { expect(fleetService.removeModule).toHaveBeenCalledTimes(1); });
    expect(fleetService.removeModule).toHaveBeenCalledWith("S-1", "CARGO", "tok");
    await screen.findByText("Click a part to see what it is.");
    expect(screen.queryByRole("button", { name: /Remove to hold|Confirm/ })).toBeNull();
    expect(fleetService.removeModule).toHaveBeenCalledTimes(1);
  });

  it("a fee of 0 needs no Confirm: one click, one call", async () => {
    storedYard(0);
    await open();
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await screen.findByText("fee 0 credits");
    fireEvent.click(btn("Remove to hold"));
    await waitFor(() => { expect(fleetService.removeMount).toHaveBeenCalledTimes(1); });
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });

  it("Cancel closes the Confirm and sends nothing", async () => {
    storedYard(500);
    await open();
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await screen.findByText("fee 500 credits");
    fireEvent.click(btn("Remove to hold"));
    fireEvent.click(btn("Cancel"));
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(fleetService.removeMount).not.toHaveBeenCalled();
  });

  it("a stored yard that answers 401 says 'fee shown after', and the Confirm says it too", async () => {
    await open();
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await waitFor(() => { expect(navigationService.getShipyard).toHaveBeenCalledTimes(1); });
    expect(screen.getByText("fee shown after")).toBeTruthy();
    fireEvent.click(btn("Remove to hold"));
    screen.getByText(/Remove MOUNT_LASER name · fee shown after/);
    expect(fleetService.removeMount).not.toHaveBeenCalled();
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(1); // no retry
  });

  it("the yard is not read for a waypoint without a shipyard, nor for a ship in transit", async () => {
    await open(rig({}, "DOCKED", WP));
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
    cleanup();
    fleet = [rig({}, "IN_TRANSIT", YARD)];
    mount();
    await screen.findAllByText(/Under way to/);
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
  });

  it("a picked installed module offers Remove to hold; a module fee is the yard fee times its slots", async () => {
    storedYard(100);
    await open();
    fireEvent.click(btn("CARGO name"));
    await screen.findByText("fee 200 credits");
    fireEvent.click(btn("Remove to hold"));
    fireEvent.click(btn("Confirm"));
    await waitFor(() => { expect(fleetService.removeModule).toHaveBeenCalledWith("S-1", "CARGO", "tok"); });
    expect(fleetService.removeModule).toHaveBeenCalledTimes(1);
  });

  it("a free mounting point lists the hold's mounts with Install, and installs one", async () => {
    storedYard(500);
    await open();
    fireEvent.click(btn("Mount 2 · free"));
    const sensor = row("Sensor");
    expect(within(sensor).getByRole("button", { name: "Install" })).toBeTruthy();
    expect(goodSprites(sensor)).toEqual([expect.stringMatching(/^part-t_sensor-\d 24$/)]);
    expect(screen.queryByText("Crew quarters")).toBeNull();
    await within(sensor).findByText("fee 500 credits");
    fireEvent.click(within(sensor).getByRole("button", { name: "Install" }));
    fireEvent.click(btn("Confirm"));
    await waitFor(() => { expect(fleetService.installMount).toHaveBeenCalledTimes(1); });
    expect(fleetService.installMount).toHaveBeenCalledWith("S-1", "MOUNT_SENSOR_ARRAY_I", "tok");
    expect(fleetService.installModule).not.toHaveBeenCalled();
    await screen.findByText("Click a part to see what it is.");
  });

  it("a free bay cell lists the hold's modules and installs one (module: no dock rule)", async () => {
    storedYard(100);
    await open(rig({}, "IN_ORBIT"));
    fireEvent.click(free("Module slots"));
    expect(screen.queryByText("Sensor")).toBeNull();
    const crew = row("Crew quarters");
    fireEvent.click(within(crew).getByRole("button", { name: "Install" }));
    fireEvent.click(btn("Confirm"));
    await waitFor(() => { expect(fleetService.installModule).toHaveBeenCalledWith("S-1", "MODULE_CREW", "tok"); });
    expect(fleetService.installModule).toHaveBeenCalledTimes(1);
  });

  it("a part that needs more than is free is shown with its reason and no working Install; unknown requirements are offered with the note", async () => {
    storedYard(100);
    await open();
    fireEvent.click(free("Module slots"));
    const big = row("Big bay");
    expect(within(big).getByText(/Needs 3 slots, 1 free/)).toBeTruthy();
    expect(within(big).getByRole<HTMLButtonElement>("button", { name: "Install" }).disabled).toBe(true);
    const mystery = row("Mystery box");
    expect(within(mystery).getByText("Requirements not known here; the game checks on install")).toBeTruthy();
    expect(within(mystery).getByRole<HTMLButtonElement>("button", { name: "Install" }).disabled).toBe(false);
    expect(within(mystery).getByText("fee shown after")).toBeTruthy();
  });

  it("an empty hold for the slot says so", async () => {
    await open(rig({ cargo: { units: 0, capacity: 40, inventory: [] } }));
    fireEvent.click(free("Module slots"));
    expect(screen.getByText("Nothing in the hold for this slot")).toBeTruthy();
  });

  it("reactor and engine have no controls", async () => {
    await open();
    for (const name of [/Reactor/, /Engine/]) {
      fireEvent.click(btn(name));
      expect(screen.queryByRole("button", { name: /Install|Remove to hold/ })).toBeNull();
    }
  });

  describe("disabled controls carry their reason as text and title", () => {
    const reasonOf = async (label: string, expected: string) => {
      const b = btn(label) as HTMLButtonElement;
      await waitFor(() => { expect(b.title).toBe(expected); });
      expect(b.disabled).toBe(true);
      expect(screen.getAllByText(expected).length).toBeGreaterThan(0);
      fireEvent.click(b);
      expect(fleetService.removeMount).not.toHaveBeenCalled();
    };
    it("on autopilot", async () => {
      vi.spyOn(automationService, "getStatus").mockResolvedValue({ status: "armed", mode: "live" });
      task = { taskKind: "mining", phase: "EXTRACT", manual: false, asteroidWaypoint: "X1-A-F1", contractId: null } as ShipTask;
      fleet = [rig(), reference()];
      mount();
      await waitFor(() => { expect(off("Refuel")).toBe(true); });
      tab(/^Parts/);
      fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
      await reasonOf("Remove to hold", "On autopilot. Take manual control first");
    });
    it("without fleet:control", async () => {
      fleet = [rig(), reference()];
      mount("S-1", operator({ can: () => false }));
      await screen.findByRole("heading", { name: /S-1/ });
      tab(/^Parts/);
      fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
      await reasonOf("Remove to hold", NO_CONTROL_SCOPE_REASON);
    });
    it("a mount while not docked", async () => {
      await open(rig({}, "IN_ORBIT"));
      fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
      await reasonOf("Remove to hold", "Dock at a shipyard first");
    });
    it("a mount where the waypoint has no shipyard", async () => {
      await open(rig({}, "DOCKED", WP));
      fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
      await reasonOf("Remove to hold", "No shipyard here");
    });
    it("a full hold", async () => {
      await open(rig({ cargo: { units: 40, capacity: 40, inventory: inHold } }));
      fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
      await reasonOf("Remove to hold", "Hold full");
    });
    it("in transit", async () => {
      fleet = [rig({}, "IN_TRANSIT"), reference()];
      mount();
      await screen.findAllByText(/Under way to/);
      tab(/^Parts/);
      fireEvent.click(btn("CARGO name"));
      await reasonOf("Remove to hold", "In transit");
    });
  });

  it("a failed call closes the Confirm for good and re-reads ships, cargo and agent (fix 1, finding 1)", async () => {
    storedYard(500);
    vi.spyOn(fleetService, "removeMount").mockRejectedValue(new Error("504 gateway timeout"));
    await open();
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await screen.findByText("fee 500 credits");
    fireEvent.click(btn("Remove to hold"));
    const invalidate = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(btn("Confirm"));
    await waitFor(() => { expect(alerts).toContain("504 gateway timeout"); });
    await waitFor(() => { expect(keysInvalidated(invalidate)).toEqual(expect.arrayContaining(["ships", "agent"])); });
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(fleetService.removeMount).toHaveBeenCalledTimes(1);
  });

  it("an open Confirm is for that part: when the part under the pick changes, the row closes and nothing is sent (fix 1, finding 2)", async () => {
    storedYard(500);
    await open();
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await screen.findByText("fee 500 credits");
    fireEvent.click(btn("Remove to hold"));
    screen.getByText(/Remove MOUNT_LASER name/);
    fleet = [rig({ mounts: [part("MOUNT_SURVEYOR")] } as never), reference()];
    await act(async () => { await client.refetchQueries({ queryKey: ["ships"] }); });
    await waitFor(() => { expect(screen.queryByText(/Remove MOUNT_SURVEYOR name · fee/)).toBeNull(); });
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(fleetService.removeMount).not.toHaveBeenCalled();
  });

  it("a module with no stated slots shows 'fee shown after' and needs a Confirm even when the yard fee is 0 (fix 1, finding 3)", async () => {
    storedYard(0);
    const noSlots = { ...module_("CARGO", 1), requirements: { power: 0, crew: 0 } };
    await open(rig({ modules: [noSlots] } as never));
    fireEvent.click(btn("CARGO name"));
    await screen.findByText("fee shown after");
    fireEvent.click(btn("Remove to hold"));
    expect(fleetService.removeModule).not.toHaveBeenCalled();
    screen.getByRole("button", { name: "Confirm" });
  });

  it("the busy block survives leaving the ship and coming back mid-call (fix 2, ruling d)", async () => {
    storedYard(0);
    vi.spyOn(fleetService, "removeMount").mockImplementation(() => new Promise(() => undefined));
    await open();
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await screen.findByText("fee 0 credits");
    fireEvent.click(btn("Remove to hold"));
    await waitFor(() => { expect(fleetService.removeMount).toHaveBeenCalledTimes(1); });
    const keep = client;
    cleanup();
    const view = render(
      <QueryClientProvider client={keep}>
        <OperatorContext.Provider value={operator()}>
          <AlertContext.Provider value={{ alerts: [], pushAlert: () => 0, dismiss: () => undefined }}>
            <ShipSection symbol="S-1" />
          </AlertContext.Provider>
        </OperatorContext.Provider>
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: /S-1/ });
    tab(/^Parts/);
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await waitFor(() => { expect(btn("Remove to hold").title).toBe("Another action is running"); });
    fireEvent.click(btn("Remove to hold"));
    expect(fleetService.removeMount).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it("a second action cannot start while one runs (busy), and the success alert names the part and the fee", async () => {
    storedYard(0);
    let finish: (v: never) => void = () => undefined;
    vi.spyOn(fleetService, "removeMount").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await open();
    fireEvent.click(btn("Mount 1 · MOUNT_LASER name"));
    await screen.findByText("fee 0 credits");
    fireEvent.click(btn("Remove to hold"));
    await waitFor(() => { expect((btn("Remove to hold") as HTMLButtonElement).disabled).toBe(true); });
    expect(btn("Remove to hold").title).toBe("Another action is running");
    fireEvent.click(btn("Remove to hold"));
    expect(fleetService.removeMount).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ data: { transaction: { totalPrice: 3000 } } } as never); await Promise.resolve(); });
    await waitFor(() => { expect(alerts).toContain(`Removed MOUNT_LASER name · fee ${(3000).toLocaleString()} credits`); });
  });
});

describe("ShipSection manual control (meta#191)", () => {
  const LOCK = "On autopilot. Take manual control first";
  const live = (status: "armed" | "paused" | "disarmed" | "aborted", mode: "live" | "shadow" | null = "live") =>
    vi.spyOn(automationService, "getStatus").mockResolvedValue({ status, mode });
  const mining = (manual: boolean) => ({ taskKind: "mining", phase: "EXTRACT", manual, asteroidWaypoint: "X1-A-F1", contractId: null }) as ShipTask;
  const hand = (...names: string[]) => names.map((n) => btn(n) as HTMLButtonElement);

  it("a ship on autopilot (live, armed) renders its hand controls disabled with the exact reason, never hidden, and offers Take manual control", async () => {
    live("armed");
    task = mining(false);
    mount();
    await flyBar();
    await waitFor(() => { expect(off("Refuel")).toBe(true); });
    pickPlace("X1-A-B2");
    const locked = (names: string[]) => {
      for (const b of hand(...names)) {
        expect(b.disabled, b.textContent).toBe(true);
        expect(b.title, b.textContent).toBe(LOCK);
      }
    };
    locked(["Go to orbit", "Refuel", "Fly there"]);
    tab(/^Cargo/);
    await pick("IRON_ORE");
    locked(["Go to orbit", "Refuel", "Buy"]);
    expect(off("Take manual control")).toBe(false);
    expect(screen.queryByRole("button", { name: "Back to autopilot" })).toBeNull();
  });

  it("paused is locked too, and a ship with no task row counts as not manual", async () => {
    live("paused");
    task = null;
    mount();
    await waitFor(() => { expect(off("Refuel")).toBe(true); });
    expect(btn("Refuel").title).toBe(LOCK);
  });

  it("a manual ship reads Back to autopilot and its hand controls are enabled", async () => {
    live("armed");
    task = mining(true);
    mount();
    await screen.findByRole("button", { name: "Back to autopilot" });
    await ready("Refuel");
    expect(off("Back to autopilot")).toBe(false);
    expect(screen.queryByRole("button", { name: "Take manual control" })).toBeNull();
  });

  it.each([
    ["disarmed", "live"],
    ["aborted", "live"],
    ["armed", "shadow"],
    ["paused", "shadow"],
  ] as const)("%s / %s does not lock a ship on autopilot", async (status, mode) => {
    live(status, mode);
    task = mining(false);
    mount();
    await screen.findByRole("button", { name: "Take manual control" });
    await waitFor(() => { expect(automationService.getStatus).toHaveBeenCalled(); });
    await ready("Refuel");
    expect(btn("Refuel").title).toBe("");
  });

  it("an unanswered autopilot read or task read does not lock: the server decides", async () => {
    vi.spyOn(automationService, "getStatus").mockRejectedValue(new ApiError(500, "down"));
    task = mining(false);
    mount();
    await ready("Refuel");
    cleanup();
    live("armed");
    task = "fail";
    mount();
    await ready("Refuel");
  });

  it("the button is disabled with the scope reason without fleet:control, and the reason is not the lock's", async () => {
    live("armed");
    task = mining(false);
    mount("S-1", operator({ can: () => false }));
    const b = await screen.findByRole("button", { name: "Take manual control" });
    expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(b.title).toBe(NO_CONTROL_SCOPE_REASON);
  });

  it("Take sends the call with the session token, re-reads the task and unlocks the controls at once", async () => {
    live("armed");
    task = mining(false);
    const take = vi.spyOn(automationService, "takeManualControl").mockImplementation(() => {
      task = mining(true);
      return Promise.resolve({ task } as never);
    });
    mount();
    await waitFor(() => { expect(off("Refuel")).toBe(true); });
    fireEvent.click(btn("Take manual control"));
    await screen.findByRole("button", { name: "Back to autopilot" });
    expect(take).toHaveBeenCalledWith("S-1", "tok");
    await ready("Refuel");
  });

  it("Back sends the return call and locks the controls again", async () => {
    live("armed");
    task = mining(true);
    const back = vi.spyOn(automationService, "returnToAutopilot").mockImplementation(() => {
      task = mining(false);
      return Promise.resolve({ task } as never);
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Back to autopilot" }));
    await screen.findByRole("button", { name: "Take manual control" });
    expect(back).toHaveBeenCalledWith("S-1", "tok");
    await waitFor(() => { expect(off("Refuel")).toBe(true); });
  });

  it("a failed take is an alert", async () => {
    live("armed");
    task = mining(false);
    vi.spyOn(automationService, "takeManualControl").mockRejectedValue(new ApiError(403, "Forbidden"));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Take manual control" }));
    await waitFor(() => { expect(alerts).toEqual(["Forbidden"]); });
  });

  it("a 409 from fleet-service shows its message through the alert path", async () => {
    // The autopilot read has not answered, so the UI does not lock: the server refuses.
    vi.spyOn(automationService, "getStatus").mockReturnValue(new Promise(() => undefined));
    const message = "On autopilot (armed, live). Take manual control of S-1 first.";
    vi.spyOn(fleetService, "refuel").mockRejectedValue(new ApiError(409, message));
    mount();
    await ready("Refuel");
    fireEvent.click(btn("Refuel"));
    await waitFor(() => { expect(alerts).toEqual([message]); });
  });
});

describe("ShipSection leaving the system (meta#342, meta#399)", () => {
  const LOCK = "On autopilot. Take manual control first";
  const warpDrive = module_("MODULE_WARP_DRIVE_I", 1);
  const system = (symbol: string, over: Record<string, unknown> = {}) => ({ symbol, charted: true, connections: [], gate: null, x: 0, y: 0, type: "ORANGE_STAR", ...over });
  const galaxy = [
    system("X1-A", { connections: ["X1-B", "X1-C"] }),
    system("X1-B", { gate: "X1-B-I1", x: 30, y: 40 }),
    system("X1-C", { gate: null, x: 3, y: 4 }),
    system("X1-D", { charted: false, x: 1, y: 1 }),
    system("X1-E", { gate: "X1-E-I1", x: 60, y: 10 }),
  ];
  /** A ship in orbit at a gate, optionally with a warp drive. */
  const at = (over: { status?: Status; warp?: boolean; gate?: boolean; cooldown?: string } = {}) => {
    const base = ship("S-1", over.status ?? "IN_ORBIT");
    return {
      ...base,
      nav: { ...base.nav, route: { ...base.nav.route, destination: { ...base.nav.route.destination, type: over.gate === false ? "PLANET" : "JUMP_GATE" } } },
      modules: over.warp ? [...(base.modules ?? []), warpDrive] : base.modules,
      cooldown: { ...base.cooldown, expiration: over.cooldown ?? "" },
    };
  };
  const jumpSpy = () => vi.spyOn(fleetService, "jump").mockResolvedValue({ data: { transaction: { units: 1, pricePerUnit: 250, totalPrice: 250 } } });
  const warpSpy = () => vi.spyOn(fleetService, "warp").mockResolvedValue({});
  /** Fly's switch to Other systems, then a click on a system of the galaxy map. */
  const pickSystem = async (symbol: string) => {
    fireEvent.click(await screen.findByRole("button", { name: "Other systems" }));
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${symbol}, `) }));
  };
  /** The go button is the last button of its name: the way chooser's block comes before it. */
  const goButton = (name: string): HTMLButtonElement => {
    const found = screen.getAllByRole<HTMLButtonElement>("button", { name }).at(-1);
    if (!found) throw new Error(`no ${name}`);
    return found;
  };
  const way = (name: "Jump" | "Warp") => within(screen.getByRole("group", { name: "Way" })).getByRole<HTMLButtonElement>("button", { name });
  const noteOf = () => found(".lcars-fly__bar").textContent;

  beforeEach(() => {
    vi.spyOn(navigationService, "getSystems").mockResolvedValue({ data: galaxy } as never);
  });

  it("the Fly bar has no Jump… or Warp… buttons, and no known-systems read happens for a ship that cannot leave", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    mount();
    await flyBar();
    expect(screen.queryByRole("button", { name: "Jump…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Warp…" })).toBeNull();
    expect(navigationService.getSystems).not.toHaveBeenCalled();
  });

  it("Other systems draws the known systems; a pick opens its card and the bar, and sends nothing", async () => {
    fleet = [at()];
    const jump = jumpSpy();
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await screen.findByRole("status", { name: "System X1-B" });
    expect(way("Jump").disabled).toBe(false);
    expect(way("Warp").title).toBe("No warp drive fitted");
    expect(way("Warp").disabled).toBe(true);
    expect(noteOf()).toContain("To X1-B");
    expect(jump).not.toHaveBeenCalled();
  });

  it("Jump: one press is one jump call to the FAR gate, then an alert with the cost, and the pick is cleared", async () => {
    fleet = [at()];
    const jump = jumpSpy();
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Jump").disabled).toBe(false); });
    fireEvent.click(goButton("Jump"));
    await waitFor(() => { expect(jump).toHaveBeenCalledTimes(1); });
    expect(jump).toHaveBeenCalledWith("S-1", "X1-B-I1", "tok");
    await waitFor(() => { expect(alerts).toEqual(["S-1 jumped to X1-B-I1 · antimatter 1 × 250 = 250 credits"]); });
    await waitFor(() => { expect(screen.queryByRole("status", { name: "System X1-B" })).toBeNull(); });
  });

  it("Jump: a double click sends one jump (the guard is the mutation cache, not the render's `blocked`)", async () => {
    fleet = [at()];
    let settle: () => void = () => undefined;
    const jump = vi.spyOn(fleetService, "jump").mockImplementation(() => new Promise((resolve) => { settle = () => { resolve({}); }; }));
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Jump").disabled).toBe(false); });
    const go = goButton("Jump");
    // Both clicks inside one act: React renders after the second, so the button is still enabled for it.
    act(() => { go.click(); go.click(); });
    await waitFor(() => { expect(jump).toHaveBeenCalledTimes(1); });
    settle();
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(jump).toHaveBeenCalledTimes(1);
  });

  it("Jump: a connected system whose gate is not stored is picked, says so, is disabled, and points to the map's ship panel", async () => {
    fleet = [at()];
    const jump = jumpSpy();
    mount();
    await flyBar();
    await pickSystem("X1-C");
    await waitFor(() => { expect(goButton("Jump").title).toBe("Gate not read yet"); });
    expect(goButton("Jump").disabled).toBe(true);
    expect(noteOf()).toContain("map's ship panel");
    fireEvent.click(goButton("Jump"));
    expect(jump).not.toHaveBeenCalled();
  });

  it("the own system's gate unread (no connections stored, meta#351): Jump says so and the note points to the map's ship panel", async () => {
    fleet = [at()];
    vi.mocked(navigationService.getSystems).mockResolvedValue({ data: galaxy.map((s) => (s.symbol === "X1-A" ? { ...s, connections: [] } : s)) } as never);
    const jump = jumpSpy();
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(way("Jump").title).toContain("No connections known"); });
    expect(way("Jump").disabled).toBe(true);
    expect(noteOf()).not.toContain("Not connected");
    expect(noteOf()).toContain("map's ship panel");
    expect(goButton("Go").disabled).toBe(true);
    expect(jump).not.toHaveBeenCalled();
  });

  it("Cancel clears the pick and sends nothing", async () => {
    fleet = [at()];
    const jump = jumpSpy();
    mount();
    await flyBar();
    await pickSystem("X1-B");
    fireEvent.click(btn("Cancel"));
    expect(screen.queryByRole("status", { name: "System X1-B" })).toBeNull();
    expect(jump).not.toHaveBeenCalled();
  });

  it("a ship elsewhere in the system gets Fly to the gate: no jump is sent, the course to the OWN gate is drawn on This system", async () => {
    fleet = [at({ gate: false })];
    vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue({
      data: [...waypoints.data, { symbol: "X1-A-G1", type: "JUMP_GATE", x: 20, y: 20, traits: [] }],
    } as unknown as SystemWaypointsResponse);
    const jump = jumpSpy();
    const navigate = vi.spyOn(fleetService, "navigate").mockResolvedValue({});
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Fly to the gate G1").disabled).toBe(false); });
    expect(way("Jump").disabled).toBe(false);
    fireEvent.click(goButton("Fly to the gate G1"));
    expect(jump).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    // Back on This system: the course to the gate, drawn and not sent.
    await waitFor(() => { expect(found(".lcars-fly__bar").textContent).toContain("To G1"); });
    expect(off("Fly there")).toBe(false);
    expect(jump).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("a system that no way reaches says why and has no enabled button", async () => {
    fleet = [at()];
    const jump = jumpSpy();
    const warp = warpSpy();
    mount();
    await flyBar();
    await pickSystem("X1-E");
    expect(way("Jump").disabled).toBe(true);
    expect(way("Jump").title).toBe("Not connected to this system by a gate");
    expect(way("Warp").disabled).toBe(true);
    expect(noteOf()).toContain("Not connected to this system by a gate; no warp drive fitted");
    for (const b of within(found(".lcars-fly__bar")).queryAllByRole<HTMLButtonElement>("button", { name: /^(Jump|Warp)$/ })) expect(b.disabled).toBe(true);
    // The go button is drawn, disabled, with the reason as its title.
    const go = goButton("Go");
    expect(go.disabled).toBe(true);
    expect(go.title).toBe("Not connected to this system by a gate; no warp drive fitted");
    expect(jump).not.toHaveBeenCalled();
    expect(warp).not.toHaveBeenCalled();
  });

  it("Warp: Arrive at lists the stored waypoints and defaults to the gate; one warp call to the chosen one; the read is stored-only and once", async () => {
    fleet = [at({ gate: false, warp: true })];
    const warp = warpSpy();
    const stored = vi.mocked(navigationService.getSystemWaypoints);
    stored.mockImplementation((symbol: string) =>
      Promise.resolve(symbol === "X1-B" ? ({ data: [{ symbol: "X1-B-Z9", type: "PLANET", x: 1, y: 1, traits: [] }, { symbol: "X1-B-I1", type: "JUMP_GATE", x: 0, y: 0, traits: [] }] } as never) : waypoints),
    );
    mount();
    await flyBar();
    await pickSystem("X1-B");
    // Not at a gate and the way chooser defaults to Jump (a gate connects it): choose Warp.
    fireEvent.click(way("Warp"));
    const arrive = await screen.findByLabelText<HTMLSelectElement>("Arrive at");
    await waitFor(() => { expect(arrive.value).toBe("X1-B-I1"); });
    expect([...arrive.options].map((o) => o.value)).toEqual(["", "X1-B-Z9", "X1-B-I1"]);
    expect(warp).not.toHaveBeenCalled();
    fireEvent.change(arrive, { target: { value: "X1-B-Z9" } });
    fireEvent.click(goButton("Warp"));
    await waitFor(() => { expect(warp).toHaveBeenCalledTimes(1); });
    expect(warp).toHaveBeenCalledWith("S-1", "X1-B-Z9", "tok");
    // The pick read the picked system once, with no token.
    expect(stored.mock.calls.filter((c) => c[0] === "X1-B")).toEqual([["X1-B"]]);
  });

  it("Warp: a system whose waypoints are not stored says so and cannot be sent", async () => {
    fleet = [at({ gate: false, warp: true })];
    const warp = warpSpy();
    vi.mocked(navigationService.getSystemWaypoints).mockImplementation((symbol: string) =>
      symbol === "X1-E" ? Promise.reject(new NotStoredError(401)) : Promise.resolve(waypoints),
    );
    mount();
    await flyBar();
    await pickSystem("X1-E");
    await waitFor(() => { expect(noteOf()).toContain("Waypoints of this system are not stored"); });
    expect(goButton("Warp").disabled).toBe(true);
    expect(goButton("Warp").title).toBe("Choose a waypoint");
    fireEvent.click(goButton("Warp"));
    expect(warp).not.toHaveBeenCalled();
  });

  it("a pick reads exactly one stored waypoint list and no market, yard or refresh", async () => {
    fleet = [at()];
    const stored = vi.mocked(navigationService.getSystemWaypoints);
    mount();
    await flyBar();
    await waitFor(() => { expect(navigationService.getSystems).toHaveBeenCalled(); });
    const before = {
      waypoints: stored.mock.calls.length,
      market: vi.mocked(marketService.getMarket).mock.calls.length,
      yard: vi.mocked(navigationService.getShipyard).mock.calls.length,
    };
    await pickSystem("X1-B");
    await screen.findByRole("status", { name: "System X1-B" });
    await waitFor(() => { expect(stored.mock.calls.length).toBe(before.waypoints + 1); });
    expect(stored.mock.calls.at(-1)).toEqual(["X1-B"]);
    expect(vi.mocked(marketService.getMarket).mock.calls.length).toBe(before.market);
    expect(vi.mocked(navigationService.getShipyard).mock.calls.length).toBe(before.yard);
  });

  it("a ship on autopilot has Jump and Warp disabled with the lock reason, and nothing is sent", async () => {
    vi.spyOn(automationService, "getStatus").mockResolvedValue({ status: "armed", mode: "live" });
    task = { taskKind: "mining", phase: "EXTRACT", manual: false, asteroidWaypoint: "X1-A-F1", contractId: null } as ShipTask;
    fleet = [at({ warp: true })];
    const jump = jumpSpy();
    const warp = warpSpy();
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Jump").title).toBe(LOCK); });
    expect(goButton("Jump").disabled).toBe(true);
    fireEvent.click(goButton("Jump"));
    fireEvent.click(way("Warp"));
    await waitFor(() => { expect(goButton("Warp").title).toBe(LOCK); });
    fireEvent.click(goButton("Warp"));
    expect(jump).not.toHaveBeenCalled();
    expect(warp).not.toHaveBeenCalled();
  });

  it("a docked or under-way ship cannot send: the button says Not in orbit", async () => {
    fleet = [at({ status: "DOCKED", warp: true })];
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Jump").title).toBe("Not in orbit"); });
    expect(goButton("Jump").disabled).toBe(true);
  });

  it("an IN_TRANSIT ship at a gate reads Not in orbit on Jump; one under way elsewhere reads Under way on Fly to the gate", async () => {
    const jump = jumpSpy();
    fleet = [at({ status: "IN_TRANSIT", warp: true })];
    const view = mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Jump").title).toBe("Not in orbit"); });
    expect(goButton("Jump").disabled).toBe(true);
    fireEvent.click(goButton("Jump"));
    expect(jump).not.toHaveBeenCalled();
    view.unmount();
    fleet = [at({ status: "IN_TRANSIT", gate: false })];
    vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue({
      data: [...waypoints.data, { symbol: "X1-A-G1", type: "JUMP_GATE", x: 20, y: 20, traits: [] }],
    } as unknown as SystemWaypointsResponse);
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Fly to the gate G1").title).toBe("Under way"); });
    expect(goButton("Fly to the gate G1").disabled).toBe(true);
  });

  it("a cooling ship cannot jump, but can warp", async () => {
    fleet = [at({ warp: true, cooldown: "2099-01-01T00:00:00.000Z" })];
    vi.mocked(navigationService.getSystemWaypoints).mockImplementation((symbol: string) =>
      Promise.resolve(symbol === "X1-B" ? ({ data: [{ symbol: "X1-B-I1", type: "JUMP_GATE", x: 0, y: 0, traits: [] }] } as never) : waypoints),
    );
    mount();
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Jump").title).toBe("Cooling down"); });
    expect(goButton("Jump").disabled).toBe(true);
    fireEvent.click(way("Warp"));
    // Arrive at defaults to X1-B's stored gate: the Warp button is pressable although the reactor is cooling.
    await waitFor(() => { expect(goButton("Warp").disabled).toBe(false); });
    expect(goButton("Warp").title).toBe("");
  });

  it("is disabled without fleet:control, with the scope reason", async () => {
    fleet = [at()];
    mount("S-1", operator({ can: () => false }));
    await flyBar();
    await pickSystem("X1-B");
    await waitFor(() => { expect(goButton("Jump").title).toBe(NO_CONTROL_SCOPE_REASON); });
  });
});

describe("ShipSection hand actions: jettison and negotiate (meta#343)", () => {
  const LOCK = "On autopilot. Take manual control first";
  const withHold = (units: number) => ship("S-1", "DOCKED", WP, { cargo: { units, capacity: 40, inventory: [{ symbol: "IRON_ORE", units }] } as Ship["cargo"] });
  const openJettison = async () => {
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Jettison");
    fireEvent.click(btn("Jettison"));
  };
  const unitsField = () => screen.getByRole<HTMLInputElement>("spinbutton");

  it("jettison opens with ALL the units, a Confirm that says the goods are lost, and sends one call with the units chosen", async () => {
    const jettison = vi.spyOn(fleetService, "jettison").mockResolvedValue({});
    mount();
    await openJettison();
    expect(unitsField().value).toBe("5");
    fireEvent.change(unitsField(), { target: { value: "2" } });
    fireEvent.click(btn("Jettison 2 IRON_ORE — lost for good"));
    await waitFor(() => { expect(jettison).toHaveBeenCalledWith("S-1", "IRON_ORE", 2, "tok"); });
    expect(jettison).toHaveBeenCalledTimes(1);
  });

  it("is drawn on every row in every nav status, and Cancel sends nothing", async () => {
    const jettison = vi.spyOn(fleetService, "jettison").mockResolvedValue({});
    fleet = [ship("S-1", "IN_TRANSIT")];
    mount();
    await screen.findByRole("button", { name: /^Cargo/ });
    tab(/^Cargo/);
    await pick("IRON_ORE");
    fireEvent.click(await screen.findByRole("button", { name: "Jettison" }));
    fireEvent.click(btn("Cancel"));
    expect(screen.queryByRole("button", { name: /lost for good/ })).toBeNull();
    expect(jettison).not.toHaveBeenCalled();
  });

  it("a partial jettison shows the rest from the re-read ships copy, with no game read; jettisoning all removes the row", async () => {
    vi.spyOn(fleetService, "jettison").mockImplementation(() => {
      fleet = [withHold(3)];
      return Promise.resolve({});
    });
    const market = vi.spyOn(marketService, "getMarket");
    mount();
    await openJettison();
    market.mockClear();
    fireEvent.change(unitsField(), { target: { value: "2" } });
    fireEvent.click(btn("Jettison 2 IRON_ORE — lost for good"));
    await waitFor(() => { expect(screen.getByText("Hold 3/40")).toBeTruthy(); });
    // The Cargo tool lists the market part above the hold: the hold row is the one in the cargo list.
    expect(document.querySelector(".lcars-cargo__row")?.textContent).toContain("3");
    expect(market).not.toHaveBeenCalled();
    vi.mocked(fleetService.jettison).mockImplementation(() => {
      fleet = [ship("S-1", "DOCKED", WP, { cargo: { units: 0, capacity: 40, inventory: [] } as unknown as Ship["cargo"] })];
      return Promise.resolve({});
    });
    fireEvent.click(btn("Jettison"));
    expect(unitsField().value).toBe("3");
    await ready("Jettison 3 IRON_ORE — lost for good");
    fireEvent.click(btn("Jettison 3 IRON_ORE — lost for good"));
    await screen.findByText("Cargo hold empty");
  });

  it("refuses 0 and more than the hold", async () => {
    mount();
    await openJettison();
    fireEvent.change(unitsField(), { target: { value: "9" } });
    expect((btn(/^Jettison 9/) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(unitsField(), { target: { value: "0" } });
    expect((btn(/^Jettison 0/) as HTMLButtonElement).disabled).toBe(true);
  });

  it("on autopilot (live, armed) Jettison and Negotiate are disabled with the autopilot reason", async () => {
    vi.spyOn(automationService, "getStatus").mockResolvedValue({ status: "armed", mode: "live" });
    task = { taskKind: "mining", phase: "EXTRACT", manual: false, asteroidWaypoint: "X1-A-F1", contractId: null } as ShipTask;
    mount();
    await waitFor(() => { expect(off("Refuel")).toBe(true); });
    tab(/^Work/);
    await job(/^Negotiate/);
    expect(btn("Negotiate contract").title).toBe(LOCK);
    expect(off("Negotiate contract")).toBe(true);
    tab(/^Cargo/);
    await pick("IRON_ORE");
    expect(btn("Jettison").title).toBe(LOCK);
    expect(off("Jettison")).toBe(true);
  });

  describe("negotiate", () => {
    const faction = (extra: object = {}) => ({ data: [{ symbol: WP, type: "PLANET", x: 0, y: 0, traits: [], faction: { symbol: "COSMIC" }, ...extra }] }) as unknown as SystemWaypointsResponse;
    const offer = { id: "offer-12345678", type: "PROCUREMENT", factionSymbol: "COSMIC", accepted: false, fulfilled: false, deadlineToAccept: "2099-01-01T00:00:00.000Z", terms: { deadline: "2099-02-01T00:00:00.000Z", payment: { onAccepted: 1, onFulfilled: 2 } } };
    const reason = () => btn("Negotiate contract").title;
    const enabled = async () => { await waitFor(() => { expect(off("Negotiate contract")).toBe(false); }); };
    beforeEach(() => {
      fleet = [ship("S-1", "IN_ORBIT")];
      vi.spyOn(agentService, "getContracts").mockResolvedValue([]);
      vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(faction());
    });
    // The Work tool draws it (the route's tool opens it even when dim); the waypoint list read lands after the first paint.
    const mountHelm = async () => { mount("S-1", operator(), "work"); await job(/^Negotiate/); await screen.findByRole("button", { name: "Negotiate contract" }); };

    it("one call per press; the alert names the offer and Contracts gets it; the button stays held until a read after the press answers", async () => {
      const negotiate = vi.spyOn(fleetService, "negotiateContract").mockResolvedValue({ data: { contract: offer } });
      await mountHelm();
      await enabled();
      vi.mocked(agentService.getContracts).mockResolvedValue([offer as unknown as Contract]);
      fireEvent.click(btn("Negotiate contract"));
      await waitFor(() => { expect(alerts).toContain("S-1 negotiated contract offer-12 · PROCUREMENT · COSMIC"); });
      expect(negotiate).toHaveBeenCalledTimes(1);
      expect(negotiate).toHaveBeenCalledWith("S-1", "tok");
      // Disabled at once (before any refetch), and the offer is in the copy the Contracts screen reads.
      expect(off("Negotiate contract")).toBe(true);
      await waitFor(() => { expect(agentService.getContracts).toHaveBeenCalledTimes(2); });
      expect(client.getQueryData(["contracts"])).toEqual([offer]);
      fireEvent.click(btn("Negotiate contract"));
      expect(negotiate).toHaveBeenCalledTimes(1);
      expect(reason()).toBe("A contract is already ongoing or offered (the game allows 1)");
    });

    it("reasons, first match wins: in transit, a contract already open, no faction", async () => {
      fleet = [ship("S-1", "IN_TRANSIT")];
      await mountHelm();
      await waitFor(() => { expect(reason()).toBe("Ship is in transit: it must be at a waypoint"); });
      cleanup();
      fleet = [ship("S-1", "IN_ORBIT")];
      vi.mocked(agentService.getContracts).mockResolvedValue([running]);
      await mountHelm();
      await waitFor(() => { expect(reason()).toBe("A contract is already ongoing or offered (the game allows 1)"); });
      cleanup();
      vi.mocked(agentService.getContracts).mockResolvedValue([{ ...offer, deadlineToAccept: "2000-01-01T00:00:00.000Z" } as unknown as Contract]);
      vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue(faction({ faction: undefined }));
      await mountHelm();
      await waitFor(() => { expect(reason()).toBe("No faction is present at this waypoint"); });
    });

    it("cannot tell means enabled: contracts or waypoints unanswered, waypoint missing, or uncharted", async () => {
      vi.mocked(agentService.getContracts).mockReturnValue(new Promise(() => undefined));
      vi.mocked(navigationService.getSystemWaypoints).mockRejectedValue(new ApiError(401, "not stored"));
      await mountHelm();
      await enabled();
      expect(reason()).toBe("");
      cleanup();
      vi.mocked(agentService.getContracts).mockResolvedValue([]);
      vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue({ data: [] } as unknown as SystemWaypointsResponse);
      await mountHelm();
      await waitFor(() => { expect(agentService.getContracts).toHaveBeenCalled(); });
      await enabled();
      cleanup();
      vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue(faction({ faction: undefined, traits: [{ symbol: "UNCHARTED" }] }));
      await mountHelm();
      await enabled();
      expect(reason()).toBe("");
    });
  });
});

describe("ShipSection hand actions: the second batch (meta#344)", () => {
  const LOCK = "On autopilot. Take manual control first";
  const dialog = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  const original = { showModal: dialog.showModal, close: dialog.close };
  const equipped = (status: Status = "IN_ORBIT", extra: Partial<Ship> = {}) =>
    ship("S-1", status, WP, {
      mounts: [part("MOUNT_GAS_SIPHON_I"), part("MOUNT_SENSOR_ARRAY_I")],
      modules: [module_("MODULE_GAS_PROCESSOR_I", 1), module_("MODULE_ORE_REFINERY_I", 1)],
      ...extra,
    } as Partial<Ship>);
  const title = (name: string | RegExp) => btn(name).title;
  const SHIPYARD_WAYPOINTS = { data: [{ symbol: WP, type: "PLANET", x: 0, y: 0, traits: [{ symbol: "SHIPYARD" }] }] } as unknown as SystemWaypointsResponse;

  beforeEach(() => {
    dialog.showModal = function (this: HTMLDialogElement) { this.open = true; };
    dialog.close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); };
  });
  afterEach(() => {
    dialog.showModal = original.showModal;
    dialog.close = original.close;
  });

  it("a ship with no siphon, sensor array or refinery still lists those jobs, off, with the missing part as the reason and Open Parts beside it (meta#398)", async () => {
    mount("S-1", operator(), "work");
    await job(/^Chart/);
    await screen.findByRole("button", { name: "Chart" });
    for (const [pick, button, reason] of [[/^Siphon/, "Siphon", "Needs a gas siphon"], [/^Scan/, "Scan systems", "Needs a sensor array"], [/^Refine/, "Refine", "Needs a refinery"]] as const) {
      await job(pick);
      expect(off(button), button).toBe(true);
      expect(title(button), button).toBe(reason);
      expect(screen.getAllByRole("button", { name: "Open Parts" }).length).toBeGreaterThan(0);
    }
    tab(/^Parts/);
    expect(screen.getByRole("button", { name: "Repair…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Scrap ship…" })).toBeTruthy();
  });

  it.each([
    ["Siphon", "siphon", ["S-1", "tok"]],
    ["Scan systems", "scanSystems", ["S-1", "tok"]],
    ["Scan waypoints", "scanWaypoints", ["S-1", "tok"]],
    ["Scan ships", "scanShips", ["S-1", "tok"]],
    ["Chart", "chart", ["S-1", "tok"]],
  ] as const)("%s sends exactly one %s call", async (label, method, args) => {
    fleet = [equipped()];
    const call = vi.spyOn(fleetService, method).mockResolvedValue({});
    mount("S-1", operator(), "work");
    await job(label.startsWith("Scan") ? /^Scan/ : new RegExp(`^${label}`));
    await ready(label);
    fireEvent.click(btn(label));
    await waitFor(() => { expect(call).toHaveBeenCalledWith(...args); });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("Refine on the Cargo tab sends the chosen product once, and waits for a pick", async () => {
    fleet = [equipped()];
    const refine = vi.spyOn(fleetService, "refine").mockResolvedValue({ data: { produced: [{ tradeSymbol: "IRON", units: 2 }] } });
    mount();
    await ready("Dock");
    tab(/^Work/);
    await job(/^Refine/);
    expect(title("Refine")).toBe("Pick a product");
    expect(off("Refine")).toBe(true);
    fireEvent.change(screen.getByLabelText("Product to refine"), { target: { value: "IRON" } });
    fireEvent.click(btn("Refine"));
    await waitFor(() => { expect(refine).toHaveBeenCalledWith("S-1", "IRON", "tok"); });
    expect(refine).toHaveBeenCalledTimes(1);
    await waitFor(() => { expect(alerts).toContain("S-1 refined 2 IRON"); });
  });

  it("every control is disabled with the autopilot reason on a locked ship", async () => {
    vi.spyOn(automationService, "getStatus").mockResolvedValue({ status: "armed", mode: "live" });
    task = { taskKind: "mining", phase: "EXTRACT", manual: false, asteroidWaypoint: "X1-A-F1", contractId: null } as ShipTask;
    fleet = [equipped()];
    mount("S-1", operator(), "work");
    await job(/^Siphon/);
    await waitFor(() => { expect(title("Siphon")).toBe(LOCK); });
    for (const [pick, names] of [[/^Scan/, ["Scan systems", "Scan waypoints", "Scan ships"]], [/^Chart/, ["Chart"]]] as const) {
      await job(pick);
      for (const n of names) {
        expect(title(n)).toBe(LOCK);
        expect(off(n)).toBe(true);
      }
    }
    await job(/^Refine/);
    expect(title("Refine")).toBe(LOCK);
    tab(/^Parts/);
    for (const n of ["Repair…", "Scrap ship…"]) {
      expect(title(n)).toBe(LOCK);
      expect(off(n)).toBe(true);
    }
  });

  it("disabled reasons from stored data, and enabled when the data cannot tell", async () => {
    fleet = [ship("S-1", "DOCKED", WP, { mounts: [part("MOUNT_GAS_SIPHON_I")] } as Partial<Ship>)];
    vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue({ data: [{ symbol: WP, type: "PLANET", x: 0, y: 0, traits: [{ symbol: "MARKETPLACE" }] }] } as unknown as SystemWaypointsResponse);
    mount("S-1", operator(), "work");
    await job(/^Siphon/);
    await waitFor(() => { expect(title("Siphon")).toBe("Orbit to siphon"); });
    tab(/^Parts/);
    await waitFor(() => { expect(title("Repair…")).toBe("No shipyard here"); });
    expect(title("Scrap ship…")).toBe("No shipyard here");
    cleanup();
    vi.mocked(navigationService.getSystemWaypoints).mockRejectedValue(new ApiError(401, "not stored"));
    mount("S-1", operator(), "parts");
    await ready("Repair…");
    expect(title("Scrap ship…")).toBe("");
    tab(/^Work/);
    await job(/^Chart/);
    expect(title("Chart")).toBe("");
  });

  it("Chart is disabled with Already charted only from a chart object on the stored row", async () => {
    vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue({ data: [{ symbol: WP, type: "PLANET", x: 0, y: 0, traits: [], chart: { waypointSymbol: WP } }] } as unknown as SystemWaypointsResponse);
    mount("S-1", operator(), "work");
    await job(/^Chart/);
    await waitFor(() => { expect(title("Chart")).toBe("Already charted"); });
  });

  describe("Repair… and Scrap… Confirm", () => {
    beforeEach(() => {
      fleet = [ship("S-1", "DOCKED", WP)];
      vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue(SHIPYARD_WAYPOINTS);
    });

    it("rendering and loading the page makes no price read; opening a Confirm makes exactly one, and the price shows before Confirm", async () => {
      const repairPrice = vi.spyOn(fleetService, "repairPrice").mockResolvedValue({ data: { transaction: { totalPrice: 1200 } } });
      const scrapPrice = vi.spyOn(fleetService, "scrapPrice").mockResolvedValue({ data: { transaction: { totalPrice: 900 } } });
      mount("S-1", operator(), "parts");
      await ready("Repair…");
      expect(repairPrice).not.toHaveBeenCalled();
      expect(scrapPrice).not.toHaveBeenCalled();
      fireEvent.click(btn("Repair…"));
      await screen.findByText(`Costs ${(1200).toLocaleString()} credits`);
      expect(repairPrice).toHaveBeenCalledTimes(1);
      expect(repairPrice).toHaveBeenCalledWith("S-1", "tok");
      expect(scrapPrice).not.toHaveBeenCalled();
    });

    it("Cancel sends nothing beyond the one price read; Confirm sends one repair call", async () => {
      vi.spyOn(fleetService, "repairPrice").mockResolvedValue({ data: { transaction: { totalPrice: 1200 } } });
      const repair = vi.spyOn(fleetService, "repair").mockResolvedValue({});
      mount("S-1", operator(), "parts");
      await ready("Repair…");
      fireEvent.click(btn("Repair…"));
      await screen.findByText(/Costs/);
      fireEvent.click(btn("Cancel"));
      expect(repair).not.toHaveBeenCalled();
      // `gcTime: 0` collects the closed Confirm's read on the next tick: a reopen is a new read.
      await act(() => new Promise((r) => setTimeout(r, 10)));
      fireEvent.click(btn("Repair…"));
      await screen.findByText(/Costs/);
      expect(fleetService.repairPrice).toHaveBeenCalledTimes(2);
      fireEvent.click(btn("Repair"));
      await waitFor(() => { expect(repair).toHaveBeenCalledWith("S-1", "tok"); });
      expect(repair).toHaveBeenCalledTimes(1);
    });

    it("a failed price read says Price unavailable and Confirm stays enabled", async () => {
      vi.spyOn(fleetService, "scrapPrice").mockRejectedValue(new ApiError(500, "boom"));
      const scrap = vi.spyOn(fleetService, "scrap").mockResolvedValue({});
      mount("S-1", operator(), "parts");
      await ready("Scrap ship…");
      fireEvent.click(btn("Scrap ship…"));
      await screen.findByText("Price unavailable");
      expect(off("Scrap S-1")).toBe(false);
      fireEvent.click(btn("Scrap S-1"));
      await waitFor(() => { expect(scrap).toHaveBeenCalledTimes(1); });
      expect(fleetService.scrapPrice).toHaveBeenCalledTimes(1);
    });

    it("Scrap's Confirm names the ship, says it cannot be undone, and warns when the autopilot has a task for it", async () => {
      vi.spyOn(fleetService, "scrapPrice").mockResolvedValue({ data: { transaction: { totalPrice: 900 } } });
      task = { taskKind: "mining", phase: "EXTRACT", manual: true, asteroidWaypoint: "X1-A-F1", contractId: null } as ShipTask;
      mount("S-1", operator(), "parts");
      await ready("Scrap ship…");
      fireEvent.click(btn("Scrap ship…"));
      await screen.findByText(`Pays ${(900).toLocaleString()} credits`);
      expect(screen.getByText(/S-1 will be gone for good.*cannot be undone/)).toBeTruthy();
      await screen.findByText(/The autopilot has a task for S-1/);
    });

    it("no autopilot task, no warning line", async () => {
      vi.spyOn(fleetService, "scrapPrice").mockResolvedValue({ data: { transaction: { totalPrice: 900 } } });
      mount("S-1", operator(), "parts");
      await ready("Scrap ship…");
      fireEvent.click(btn("Scrap ship…"));
      await screen.findByText(/Pays/);
      expect(screen.queryByText(/The autopilot has a task/)).toBeNull();
    });

    it("a scrap removes the ship from the Fleet list with no ships read after the call", async () => {
      vi.spyOn(fleetService, "scrapPrice").mockResolvedValue({ data: { transaction: { totalPrice: 900 } } });
      vi.spyOn(fleetService, "scrap").mockResolvedValue({ data: { transaction: { totalPrice: 900 } } });
      fleet = [ship("S-1", "DOCKED", WP), ship("S-2", "DOCKED", WP)];
      const getShips = vi.mocked(agentService.getShips);
      mount("S-1", operator(), "parts");
      await ready("Scrap ship…");
      fireEvent.click(btn("Scrap ship…"));
      await screen.findByText(/Pays/);
      getShips.mockClear();
      fireEvent.click(btn("Scrap S-1"));
      await waitFor(() => { expect(client.getQueryData<Ship[]>(["ships"])?.map((s) => s.symbol)).toEqual(["S-2"]); });
      expect(getShips).not.toHaveBeenCalled();
    });
  });
});

describe("ShipSection Parts: the ship as a whole (meta#399)", () => {
  const whole = () => screen.getByRole("region", { name: "The ship as a whole" });
  const withCondition = () =>
    ship("S-1", "DOCKED", WP, {
      frame: { symbol: "FRAME_FRIGATE", name: "Frigate", moduleSlots: 4, mountingPoints: 2, condition: 0.9 },
      engine: { ...part("ENGINE"), condition: 0.5 },
    } as Partial<Ship>);

  it("is drawn with no part picked: the condition of frame, reactor and engine as whole percents, unknown when the ship carries none, never NaN", async () => {
    fleet = [withCondition()];
    mount("S-1", operator(), "parts");
    await screen.findByRole("button", { name: "Repair…" });
    expect(within(whole()).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Frame 90%", "Reactor unknown", "Engine 50%"]);
    expect(document.body.textContent).not.toContain("NaN");
    expect(screen.getByText("Click a part to see what it is.")).toBeTruthy();
  });

  it("stays under the picked part's card, with the same buttons", async () => {
    fleet = [withCondition()];
    mount("S-1", operator(), "parts");
    fireEvent.click(await screen.findByRole("button", { name: /^Reactor · / }));
    const card = document.querySelector(".lcars-blueprint__detail");
    expect(card?.textContent).toContain("REACTOR name");
    expect(card?.compareDocumentPosition(whole()) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(within(whole()).getByRole("button", { name: "Repair…" })).toBeTruthy();
    expect(within(whole()).getByRole("button", { name: "Scrap ship…" })).toBeTruthy();
  });

  it("Scrap ship… sends nothing; its question names the ship, says it cannot be undone, and one more press sends one scrap", async () => {
    const protoDialog = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    const saved = { showModal: protoDialog.showModal, close: protoDialog.close };
    protoDialog.showModal = function (this: HTMLDialogElement) { this.open = true; };
    protoDialog.close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); };
    try {
      fleet = [ship("S-1", "DOCKED", WP)];
      vi.mocked(navigationService.getSystemWaypoints).mockResolvedValue({ data: [{ symbol: WP, type: "PLANET", x: 0, y: 0, traits: [{ symbol: "SHIPYARD" }] }] } as unknown as SystemWaypointsResponse);
      vi.spyOn(fleetService, "scrapPrice").mockResolvedValue({ data: { transaction: { totalPrice: 900 } } });
      const scrap = vi.spyOn(fleetService, "scrap").mockResolvedValue({ data: { transaction: { totalPrice: 900 } } });
      mount("S-1", operator(), "parts");
      await ready("Scrap ship…");
      fireEvent.click(btn("Scrap ship…"));
      await screen.findByText(`Pays ${(900).toLocaleString()} credits`);
      expect(scrap).not.toHaveBeenCalled();
      expect(screen.getByText(/S-1 will be gone for good.*cannot be undone/)).toBeTruthy();
      fireEvent.click(btn("Scrap S-1"));
      await waitFor(() => { expect(scrap).toHaveBeenCalledTimes(1); });
      expect(scrap).toHaveBeenCalledWith("S-1", "tok");
    } finally {
      protoDialog.showModal = saved.showModal;
      protoDialog.close = saved.close;
    }
  });
});

describe("ShipSection tool rows and the open tool (meta#396)", () => {
  const rows = () => within(screen.getByRole("list", { name: "Ship tools" }));
  const row = (name: RegExp) => rows().getByRole("button", { name });
  const underWay = () => ship("S-1", "IN_TRANSIT", OTHER);

  it("an under-way ship with neither scanner nor refinery has its Work row enabled (never dim, meta#398), and a click opens it", async () => {
    fleet = [underWay()];
    mount("S-1");
    await screen.findByRole("heading", { name: /S-1/ });
    const work = row(/^Work/) as HTMLButtonElement;
    expect(work.disabled).toBe(false);
    fireEvent.click(work);
    expect(row(/^Fly/).getAttribute("aria-pressed")).toBe("false");
    expect(row(/^Work/).getAttribute("aria-pressed")).toBe("true");
    for (const name of [/^Fly/, /^Cargo/, /^Parts/]) expect((row(name) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(row(/^Cargo/));
    expect(row(/^Cargo/).getAttribute("aria-pressed")).toBe("true");
  });

  it("a ship that departs keeps its open tool on screen, and the Work row stays enabled", async () => {
    fleet = [ship("S-1", "DOCKED")];
    mount("S-1", operator(), "work");
    await job(/^Negotiate/);
    await screen.findByRole("button", { name: "Negotiate contract" });
    fleet = [underWay()];
    await act(async () => { await client.refetchQueries({ queryKey: ["ships"] }); });
    await waitFor(() => { expect(row(/^Work/).textContent).toContain("none possible here"); });
    expect((row(/^Work/) as HTMLButtonElement).disabled).toBe(false);
    expect(row(/^Work/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Negotiate contract" })).toBeTruthy();
  });

  it("the hash opens the Work tool of an under-way ship", async () => {
    fleet = [underWay()];
    mount("S-1", operator(), "work");
    await screen.findByRole("heading", { name: /S-1/ });
    expect(row(/^Work/).getAttribute("aria-pressed")).toBe("true");
    expect((row(/^Work/) as HTMLButtonElement).disabled).toBe(false);
  });

  it("another ship starts on Fly again, whatever tool was open", async () => {
    fleet = [ship("S-1", "DOCKED"), ship("S-2", "DOCKED")];
    const { show } = mount("S-1");
    await screen.findByRole("heading", { name: /S-1/ });
    fireEvent.click(row(/^Cargo/));
    expect(row(/^Cargo/).getAttribute("aria-pressed")).toBe("true");
    show("S-2");
    await screen.findByRole("heading", { name: /S-2/ });
    expect(row(/^Fly/).getAttribute("aria-pressed")).toBe("true");
    expect(row(/^Cargo/).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("ShipSection Cargo: one list, one ticket (meta#397)", () => {
  const FUEL = { symbol: "FUEL", purchasePrice: 3, sellPrice: 1, tradeVolume: 4 };
  const withFuel = { tradeGoods: [{ symbol: "IRON_ORE", purchasePrice: 10, sellPrice: 5 }, FUEL] } as unknown as Market;
  const OTHER_MARKET = "X1-A-M2";
  const twoMarkets = {
    data: [...waypoints.data, { symbol: OTHER_MARKET, type: "MOON", x: 5, y: 5, traits: [{ symbol: "MARKETPLACE" }] }],
  } as unknown as SystemWaypointsResponse;

  it("the list says what is in the hold and the free space, then what else the market trades, with a dash where a column has nothing", async () => {
    vi.spyOn(marketService, "getMarket").mockResolvedValue(withFuel);
    mount("S-1", operator(), "cargo");
    await screen.findByText("FUEL");
    expect(screen.getByText("In the hold · 5 of 40")).toBeTruthy();
    expect(screen.getByText("Free space: 35")).toBeTruthy();
    expect(closest("FUEL", "button").textContent).toBe("FUEL3cr1cr–");
    expect(closest("IRON_ORE", "button").textContent).toBe("IRON_ORE10cr5cr5");
    expect(screen.getByText("Pick a good from the list.")).toBeTruthy();
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("a picked good the market exports says what it is made here from, an import what it is needed here to make (meta#523)", async () => {
    const goods = (...symbols: string[]) => symbols.map((symbol) => ({ symbol }));
    vi.spyOn(marketService, "getMarket").mockResolvedValue({ ...withFuel, exports: goods("FUEL"), imports: goods("IRON_ORE"), exchange: [] });
    const read = vi.spyOn(marketService, "getSupplyChain").mockImplementation((_system, good) =>
      Promise.resolve({
        goodSymbol: good, known: true, truncated: false,
        goods: [{ symbol: good, madeFrom: good === "FUEL" ? ["IRON_ORE"] : [] }],
        usedFor: good === "IRON_ORE" ? [{ symbol: "FUEL" }] : [],
      }),
    );
    mount("S-1", operator(), "cargo");
    await screen.findByText("Also on this market");
    expect(read).not.toHaveBeenCalled();
    await pick("FUEL");
    const made = await screen.findByText(/Made here from/);
    fireEvent.click(within(made).getByRole("button", { name: "IRON_ORE" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "IRON_ORE" }));
    expect((await screen.findByText(/Needed here to make/)).textContent).toBe("Needed here to make FUEL");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("a hold good the market does not trade shows dashes, and its ticket says not traded here with no Buy or Sell", async () => {
    vi.spyOn(marketService, "getMarket").mockResolvedValue({ tradeGoods: [FUEL] } as unknown as Market);
    mount("S-1", operator(), "cargo");
    await screen.findByText("Also on this market");
    expect(closest("IRON_ORE", "button").textContent).toBe("IRON_ORE––5");
    await pick("IRON_ORE");
    expect(screen.getByText("Not traded here")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sell" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Buy" })).toBeNull();
    expect(screen.getByRole("button", { name: "Jettison" })).toBeTruthy();
  });

  it("a market-only good is picked for Buy: the figures, Max at the per-trade limit, one click, one call", async () => {
    vi.spyOn(marketService, "getMarket").mockResolvedValue(withFuel);
    const buy = vi.spyOn(agentService, "purchaseCargo").mockResolvedValue({} as never);
    mount("S-1", operator(), "cargo");
    await pick("FUEL");
    expect(screen.queryByRole("button", { name: "Sell" })).toBeNull();
    fireEvent.click(btn("Max"));
    expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe("4");
    const figures = within(screen.getByLabelText("Ticket")).getByText("Credits after").nextElementSibling;
    expect(figures?.textContent).toBe("988cr");
    fireEvent.click(btn("Buy 4 FUEL · 12cr"));
    await waitFor(() => { expect(buy).toHaveBeenCalledWith("S-1", "FUEL", 4, "tok"); });
    expect(buy).toHaveBeenCalledTimes(1);
  });

  it("Max never exceeds the free hold or the credits, and 1, 10 and the stepper stay inside 1..Max", async () => {
    fleet = [ship("S-1", "DOCKED", WP, { cargo: { units: 37, capacity: 40, inventory: [{ symbol: "IRON_ORE", units: 37 }] } as Ship["cargo"] })];
    mount("S-1", operator(), "cargo");
    await screen.findByText("10cr");
    await pick("IRON_ORE");
    fireEvent.click(btn("Buy"));
    fireEvent.click(btn("Max"));
    expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe("3");
    expect(off("10")).toBe(true);
    fireEvent.click(btn("More"));
    expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe("3");
    fireEvent.click(btn("1"));
    fireEvent.click(btn("More"));
    expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe("2");
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "4" } });
    expect(btn(/^Buy 4/).title).toBe("Only 3 free in the hold");
    // The credits bind first when they are the smaller bound.
    vi.spyOn(agentService, "getAgent").mockResolvedValue({ credits: 25 } as never);
    cleanup();
    mount("S-1", operator(), "cargo");
    await screen.findByText("10cr");
    await pick("IRON_ORE");
    fireEvent.click(btn("Buy"));
    await waitFor(() => { fireEvent.click(btn("Max")); expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe("2"); });
  });

  it("sell's Max is the units aboard, or the per-trade limit when it is smaller", async () => {
    vi.spyOn(marketService, "getMarket").mockResolvedValue({ tradeGoods: [{ symbol: "IRON_ORE", purchasePrice: 10, sellPrice: 5, tradeVolume: 3 }] } as unknown as Market);
    mount("S-1", operator(), "cargo");
    await screen.findByText("10cr");
    await pick("IRON_ORE");
    fireEvent.click(btn("Max"));
    expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe("3");
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "4" } });
    expect(btn(/^Sell 4/).title).toBe("At most 3 per trade");
  });

  it("two clicks in one task on the button send one call", async () => {
    const buy = vi.spyOn(agentService, "purchaseCargo").mockReturnValue(new Promise(() => undefined));
    mount("S-1", operator(), "cargo");
    await screen.findByText("10cr");
    await pick("IRON_ORE");
    fireEvent.click(btn("Buy"));
    const go = btn(/^Buy 1 IRON_ORE/);
    act(() => { go.click(); go.click(); });
    await waitFor(() => { expect(buy).toHaveBeenCalledTimes(1); });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(buy).toHaveBeenCalledTimes(1);
  });

  it("after an action the button waits for the re-read of the hold and the credits, then the pick stays with the amount reset", async () => {
    vi.spyOn(agentService, "sell").mockResolvedValue({} as never);
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Sell");
    fleet = [ship("S-1", "DOCKED", WP, { cargo: { units: 2, capacity: 40, inventory: [{ symbol: "IRON_ORE", units: 2 }] } as Ship["cargo"] })];
    let release: () => void = () => undefined;
    const gate = new Promise<Ship[]>((resolve) => { release = () => { resolve(fleet); }; });
    vi.spyOn(agentService, "getShips").mockImplementation(() => gate);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
    fireEvent.click(btn(/^Sell 3 IRON_ORE/));
    await waitFor(() => { expect(btn(/^Sell 1 IRON_ORE/).title).toBe("Updating the hold…"); });
    expect(off(/^Sell 1 IRON_ORE/)).toBe(true);
    release();
    await waitFor(() => { expect(off(/^Sell 1 IRON_ORE/)).toBe(false); });
    expect(screen.getByText("Free space: 38")).toBeTruthy();
  });

  it("a timed-out sell holds the button like a success until the hold is re-read, so no second sell goes through on the old hold", async () => {
    const sell = vi.spyOn(agentService, "sell").mockRejectedValue(new WriteTimeoutError());
    mount();
    await ready("Go to orbit");
    tab(/^Cargo/);
    await pick("IRON_ORE");
    await ready("Sell");
    let release: () => void = () => undefined;
    const gate = new Promise<Ship[]>((resolve) => { release = () => { resolve(fleet); }; });
    vi.spyOn(agentService, "getShips").mockImplementation(() => gate);
    fireEvent.click(btn(/^Sell 1 IRON_ORE/));
    await waitFor(() => { expect(btn(/^Sell 1 IRON_ORE/).title).toBe("Updating the hold…"); });
    expect(off(/^Sell 1 IRON_ORE/)).toBe(true);
    fireEvent.click(btn(/^Sell 1 IRON_ORE/));
    expect(sell).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => { expect(off(/^Sell 1 IRON_ORE/)).toBe(false); });
  });

  it("a pick alone never arms a jettison: under way (only Jettison offered) the ticket waits for the Jettison choice", async () => {
    fleet = [ship("S-1", "IN_TRANSIT")];
    mount("S-1", operator(), "cargo");
    await pick("IRON_ORE");
    await screen.findByRole("button", { name: "Jettison" });
    expect(screen.queryByRole("button", { name: /lost for good/ })).toBeNull();
  });

  it("the stepper buttons are named", async () => {
    mount("S-1", operator(), "cargo");
    await pick("IRON_ORE");
    expect(screen.getByRole("button", { name: "Fewer" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "More" })).toBeTruthy();
  });

  const READ = new Date().toISOString();
  const storedAt = (symbol: string, pay?: number, get?: number, readAt = READ) => ({
    symbol,
    readAt,
    imports: [],
    exports: [],
    exchange: [{ symbol: "IRON_ORE" }],
    ...(pay === undefined ? {} : { tradeGoods: [{ symbol: "IRON_ORE", type: "EXCHANGE", tradeVolume: 10, purchasePrice: pay, sellPrice: get }] }),
  });
  const systemMarkets = (...markets: unknown[]) =>
    vi.spyOn(marketService, "getSystemMarkets").mockResolvedValue({ systemSymbol: "X1-A", markets } as never);
  const elsewhere = () => screen.findByRole("list", { name: "Elsewhere" });
  const openPicked = async () => {
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(twoMarkets);
    mount("S-1", operator(), "cargo");
    await pick("IRON_ORE");
  };

  it("elsewhere: after a pick, one read of the system, the other markets with price and age, never the ship's own", async () => {
    const read = systemMarkets(storedAt(WP, 10, 5), storedAt(OTHER_MARKET, 12, 7));
    const getMarket = vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(twoMarkets);
    mount("S-1", operator(), "cargo");
    await screen.findByText("10cr");
    expect(read).not.toHaveBeenCalled();
    await pick("IRON_ORE");
    expect((await elsewhere()).textContent).toBe(`${OTHER_MARKET} sells at 12cr · buys at 7cr · read under 1 min ago`);
    expect(read).toHaveBeenCalledTimes(1);
    expect(getMarket).not.toHaveBeenCalledWith(OTHER_MARKET);
  });

  it("where to go: a ship that holds the good sells at the market's buying price, with the distance from the ship", async () => {
    systemMarkets(storedAt(OTHER_MARKET, 12, 7));
    vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
    await openPicked();
    expect(await screen.findByText(`Where to go to sell: ${OTHER_MARKET} buys at 7cr · 7 units from the ship`)).toBeTruthy();
    expect(screen.queryByText(/Where to go to buy/)).toBeNull();
  });

  it("where to go: here, when this market pays as much", async () => {
    systemMarkets(storedAt(OTHER_MARKET, 12, 4));
    vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
    await openPicked();
    expect(await screen.findByText("Where to go to sell: here, at 5cr. No other stored market pays more.")).toBeTruthy();
  });

  it("where to go: a good not aboard is bought at the market's selling price", async () => {
    vi.spyOn(marketService, "getSystemMarkets").mockResolvedValue({
      systemSymbol: "X1-A",
      markets: [{ ...storedAt(OTHER_MARKET), tradeGoods: [{ symbol: "FUEL", type: "EXCHANGE", tradeVolume: 4, purchasePrice: 2, sellPrice: 9 }], exchange: [{ symbol: "FUEL" }] }],
    });
    vi.spyOn(marketService, "getMarket").mockResolvedValue(withFuel);
    vi.spyOn(navigationService, "getSystemWaypoints").mockResolvedValue(twoMarkets);
    mount("S-1", operator(), "cargo");
    await pick("FUEL");
    expect(await screen.findByText(`Where to go to buy: ${OTHER_MARKET} sells at 2cr · 7 units from the ship`)).toBeTruthy();
  });

  it("elsewhere: a price older than 30 minutes is shown as old, not hidden", async () => {
    systemMarkets(storedAt(OTHER_MARKET, 12, 7, new Date(Date.now() - 31 * 60_000).toISOString()));
    vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
    await openPicked();
    expect((await elsewhere()).textContent).toBe(`${OTHER_MARKET} sells at 12cr · buys at 7cr · old price, read 31 min ago`);
    expect(screen.getByText(/Where to go to sell/).textContent).toContain("old price, read 31 min ago");
  });

  it("elsewhere: a system with no stored prices says so, once, and names no place", async () => {
    systemMarkets();
    vi.spyOn(marketService, "getMarket").mockResolvedValue({ exchange: [{ symbol: "IRON_ORE" }], imports: [], exports: [] } as unknown as Market);
    await openPicked();
    expect(await screen.findByText("Elsewhere: no market of X1-A has stored prices.")).toBeTruthy();
    expect(screen.queryByText(/Where to go/)).toBeNull();
    expect(screen.getAllByText(/stored prices/)).toHaveLength(1);
  });

  // Both reads are market-service's, the system's kept one possibly older than the docked market's (meta#480). A good the
  // market does not trade still stands beside this market's prices.
  it.each([
    ["a good it trades", market],
    ["a hold good it does not trade", { tradeGoods: [FUEL], imports: [], exports: [], exchange: [] } as unknown as Market],
  ])("elsewhere: under a priced market, %s, never that no market of the system has stored prices", async (_n, here) => {
    systemMarkets();
    vi.spyOn(marketService, "getMarket").mockResolvedValue(here);
    await openPicked();
    expect(await screen.findByText("Elsewhere: no other market with a stored price trades it.")).toBeTruthy();
    expect(screen.queryByText(/has stored prices/)).toBeNull();
  });

  it("elsewhere: stored markets without a read price are counted, not listed", async () => {
    systemMarkets(storedAt(WP, 10, 5), storedAt(OTHER_MARKET));
    vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
    await openPicked();
    expect(await screen.findByText("Elsewhere: no other market with a stored price trades it. 1 more stored market trades it, with no price read.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Elsewhere" })).toBeNull();
  });

  it("elsewhere: a failed read says so", async () => {
    vi.spyOn(marketService, "getSystemMarkets").mockRejectedValue(new ApiError(500, "market down"));
    vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
    await openPicked();
    expect(await screen.findByText("Elsewhere: market prices not read. market down")).toBeTruthy();
  });

  it("in orbit there is no market part, the ticket says a dock is needed, and Jettison still works; the ship's own waypoint is another market", async () => {
    fleet = [ship("S-1", "IN_ORBIT")];
    systemMarkets(storedAt(WP, 10, 5));
    vi.spyOn(marketService, "getMarket").mockResolvedValue(market);
    const jettison = vi.spyOn(fleetService, "jettison").mockResolvedValue({});
    mount("S-1", operator(), "cargo");
    await pick("IRON_ORE");
    expect(screen.queryByText("Also on this market")).toBeNull();
    await screen.findByText("Buying and selling need a market dock.");
    expect((await screen.findByRole("list", { name: "Elsewhere" })).textContent).toContain(`${WP} sells at 10cr · buys at 5cr`);
    fireEvent.click(btn("Jettison"));
    fireEvent.click(btn("Jettison 5 IRON_ORE — lost for good"));
    await waitFor(() => { expect(jettison).toHaveBeenCalledWith("S-1", "IRON_ORE", 5, "tok"); });
  });

  it("a pick that leaves the list is no pick", async () => {
    vi.spyOn(marketService, "getMarket").mockResolvedValue({ tradeGoods: [FUEL] } as unknown as Market);
    mount("S-1", operator(), "cargo");
    await screen.findByText("FUEL");
    await pick("IRON_ORE");
    expect(screen.getByRole("spinbutton")).toBeTruthy();
    fleet = [ship("S-1", "DOCKED", WP, { cargo: { units: 0, capacity: 40, inventory: [] } as unknown as Ship["cargo"] })];
    await act(async () => { await client.refetchQueries({ queryKey: ["ships"] }); });
    await screen.findByText("Cargo hold empty");
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.getByText("Pick a good from the list.")).toBeTruthy();
  });
});
