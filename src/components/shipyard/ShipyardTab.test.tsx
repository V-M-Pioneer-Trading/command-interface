import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { LOG_IN_REASON, NO_CONTROL_SCOPE_REASON, OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService } from "../../api/agentService";
import { ApiError, NOT_STORED_NOTE, NotStoredError, WriteTimeoutError } from "../../api/client";
import { resetPurchaseHold } from "../../hooks/purchaseHold";
import { automationService, type Knob } from "../../api/automationService";
import { navigationService, type Shipyard, type Waypoint } from "../../api/navigationService";
import { queryKeys } from "../../hooks/queryKeys";
import { autopilotHref } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { RESERVE_FLOOR_KNOB } from "../autopilot/knobCatalogue";
import { PlaceHarness } from "../../testing/PlaceHarness";
import { HELD_REASON } from "./buyGate";
import { UNPRICED_NOTE } from "./yard";
import { partSpriteId } from "../../map/sprites/parts";

// The Shipyard tab of the waypoint panel with its services spied. The first describe holds the four pins that were written for the
// waypoint panel's Buy (the spend path moved here intact): their titles and `expect` lines are unchanged, and the
// reserve floor is 0 there (the rule off, as it was before the rule existed).

const SYSTEM = "X1-A";
const YARD = "X1-A-H1";
const OTHER_YARD = "X1-A-H2";

const operator = (can: boolean, isSignedIn = true): Operator => ({
  isLoaded: true,
  isSignedIn,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve(isSignedIn ? "tok" : null),
  can: () => can,
});

const waypoint = (symbol: string, traits: string[]): Waypoint =>
  ({ symbol, type: "ORBITAL_STATION", x: 0, y: 0, traits: traits.map((t) => ({ symbol: t })) });

const knob = (value: number): Knob =>
  ({ name: RESERVE_FLOOR_KNOB, class: "policy", value, default: 0, min: 0, max: 1e6, description: "" });

const shipyard = {
  shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }],
  ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000 }],
} as unknown as Shipyard;
const pricedYard = {
  shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }],
  ships: [
    { type: "SHIP_MINING_DRONE", purchasePrice: 3000 },
    { type: "SHIP_PROBE", purchasePrice: 800 },
  ],
} as unknown as Shipyard;
const DRONE_PRICE = 3000;

let credits: number;
let floor: number;
let waypoints: Waypoint[];
let yardData: Shipyard;
let alerts: string[];
let client: QueryClient;

const tree = (can: boolean, isSignedIn: boolean, symbol: string) => {
  const wp = waypoints.find((w) => w.symbol === symbol) ?? waypoint(symbol, ["MARKETPLACE", "SHIPYARD"]);
  return (
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator(can, isSignedIn)}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>
          <PlaceHarness
            key={symbol}
            systemSymbol={SYSTEM}
            waypoint={wp}
            waypoints={waypoints}
            ships={{ data: [] }}
            onPickWaypoint={() => undefined}
            onSend={() => undefined}
            onDeselect={() => undefined}
          />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>
  );
};

function mount(can = true, isSignedIn = true, symbol = YARD) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(tree(can, isSignedIn, symbol));
}

const row = (name: RegExp) => screen.findByRole<HTMLButtonElement>("button", { name });
// The yard is read only when the Shipyard row is opened: every test opens it first.
const openTab = () => {
  const open = screen.queryByRole<HTMLButtonElement>("button", { name: /^Shipyard/ });
  if (open && !open.disabled) fireEvent.click(open);
};
const openShipyard = async () => {
  openTab();
  await row(/Mining drone/);
};
const buyButton = (name = "Buy") => {
  const buy = screen.getAllByRole<HTMLButtonElement>("button", { name })[0];
  if (!buy) throw new Error("no Buy button");
  return buy;
};
const fact = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
const floorLabel = `Reserve floor · ${RESERVE_FLOOR_KNOB}`;
const settled = (key: readonly unknown[]) =>
  waitFor(() => { expect(client.getQueryState(key)?.status).not.toBe("pending"); });

beforeEach(() => {
  credits = 5000;
  floor = 0;
  waypoints = [waypoint(YARD, ["MARKETPLACE", "SHIPYARD"])];
  yardData = shipyard;
  alerts = [];
  vi.spyOn(navigationService, "getSystemWaypoints").mockImplementation(() =>
    Promise.resolve({ data: waypoints, total: waypoints.length } as never),
  );
  vi.spyOn(navigationService, "getShipyard").mockImplementation(() => Promise.resolve(yardData));
  vi.spyOn(agentService, "getAgent").mockImplementation(() => Promise.resolve({ credits } as never));
  vi.spyOn(agentService, "getShips").mockResolvedValue([]);
  vi.spyOn(agentService, "getCopyStatus").mockResolvedValue({ lastReconciledAt: "T0" } as never);
  vi.spyOn(agentService, "purchaseShip").mockResolvedValue({} as never);
  vi.spyOn(automationService, "getKnobs").mockImplementation(() => Promise.resolve([knob(floor)]));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetPurchaseHold();
  window.history.replaceState(null, "", "#");
});

describe("ShipyardSection, the moved Buy pins (reserve floor 0)", () => {
  it("buys in two steps: Buy opens Confirm (Ncr), Confirm calls purchaseShip with the type, the yard and the token", async () => {
    mount();
    await openShipyard();
    const buy = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" })[0];
    if (!buy) throw new Error("no Buy button");
    await waitFor(() => { expect(buy.disabled).toBe(false); });
    expect(agentService.purchaseShip).not.toHaveBeenCalled();

    fireEvent.click(buy);
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));

    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledTimes(1); });
    expect(agentService.purchaseShip).toHaveBeenCalledWith("SHIP_MINING_DRONE", "X1-A-H1", "tok");
  });

  it("invalidates the ships and the agent after a purchase, and closes the confirmation", async () => {
    mount();
    await openShipyard();
    const spy = vi.spyOn(client, "invalidateQueries");
    const buy = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" })[0];
    if (!buy) throw new Error("no Buy button");
    await waitFor(() => { expect(buy.disabled).toBe(false); });
    fireEvent.click(buy);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));

    await waitFor(() => { expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull(); });
    const keys = spy.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toContainEqual(queryKeys.ships());
    expect(keys).toContainEqual(queryKeys.agent());
  });

  it("invalidates the bought yard's own read after a purchase, so its supply and prices are read again", async () => {
    mount();
    await openShipyard();
    const spy = vi.spyOn(client, "invalidateQueries");
    const buy = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" })[0];
    if (!buy) throw new Error("no Buy button");
    await waitFor(() => { expect(buy.disabled).toBe(false); });
    fireEvent.click(buy);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));

    await waitFor(() => { expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull(); });
    expect(spy.mock.calls.map(([filter]) => filter?.queryKey)).toContainEqual(queryKeys.shipyard(YARD));
  });

  it("disables Confirm with 'Not enough credits' when the agent cannot pay", async () => {
    credits = 100;
    mount();
    await openShipyard();
    await waitFor(() => { expect(vi.mocked(agentService.getAgent)).toHaveBeenCalled(); });
    const buy = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" })[0];
    if (!buy) throw new Error("no Buy button");
    await waitFor(() => { expect(buy.disabled).toBe(false); });
    fireEvent.click(buy);

    const confirm = await screen.findByRole<HTMLButtonElement>("button", { name: "Confirm (3000cr)" });
    await waitFor(() => { expect(confirm.disabled).toBe(true); });
    expect(confirm.title).toBe("Not enough credits");
  });

  it("disables Buy with a reason without fleet:control, and for a type with no price", async () => {
    mount(false);
    await openShipyard();
    const [priced] = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" });
    expect(priced?.disabled).toBe(true);
    expect(priced?.title).toBe(NO_CONTROL_SCOPE_REASON);
    fireEvent.click(await row(/Probe/));
    const [unpriced] = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" });
    expect(unpriced?.disabled).toBe(true);
    expect(unpriced?.title).toBe("Dock a ship here to see price & buy");
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
  });
});

describe("ShipyardSection, a yard that lists only its types", () => {
  it("shows every type with — for price, says why, and disables Buy with the reason", async () => {
    yardData = { shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }] };
    mount();
    openTab();
    const drone = await row(/Mining drone/);
    const probe = await row(/Probe/);
    // One dash in each row: the price cell (the supply is on the card, not in the list).
    expect(within(drone).getAllByText("—")).toHaveLength(1);
    expect(within(probe).getAllByText("—")).toHaveLength(1);
    expect(screen.getByText(UNPRICED_NOTE)).toBeTruthy();
    expect(buyButton().disabled).toBe(true);
    expect(buyButton().title).toBe("Dock a ship here to see price & buy");
    expect(fact("Price")).toBe("—");
    expect(fact("Credits after")).toBe("—");
  });

  it("signed in with fleet:control, an unpriced type has a disabled Buy that says to dock a ship, and Confirm never opens", async () => {
    mount(true);
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(await row(/Probe/));
    const buy = buyButton();
    expect(buy.disabled).toBe(true);
    expect(buy.title).toBe("Dock a ship here to see price & buy");
    fireEvent.click(buy);
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
  });

  it("also says it, and disables Buy for the unpriced type only, when just some types lack a price", async () => {
    mount();
    await openShipyard();
    expect(screen.getByText(UNPRICED_NOTE)).toBeTruthy();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(await row(/Probe/));
    expect(buyButton().disabled).toBe(true);
    expect(buyButton().title).toBe("Dock a ship here to see price & buy");
  });

  it("does not say it for a fully priced yard", async () => {
    yardData = pricedYard;
    mount();
    await openShipyard();
    expect(screen.queryByText(UNPRICED_NOTE)).toBeNull();
  });

  it("shows 'No ship types listed' for a yard with an empty list", async () => {
    yardData = { shipTypes: [] };
    mount();
    openTab();
    expect(await screen.findByText("No ship types listed")).toBeTruthy();
  });
});

describe("ShipyardSection, the cash floor", () => {
  const FLOOR = 5000;

  beforeEach(() => {
    floor = FLOOR;
    yardData = pricedYard;
  });

  it("allows a purchase that leaves exactly the floor", async () => {
    credits = FLOOR + DRONE_PRICE;
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton("Buy").disabled).toBe(false); });
    expect(screen.queryByRole("status")).toBeNull();
    expect(fact("Credits after")).toBe(formatNumber(FLOOR));
    expect(fact(floorLabel)).toBe(formatNumber(FLOOR));
  });

  it("blocks a purchase one credit below the floor: the label, a disabled Buy, and a line saying by how much", async () => {
    credits = FLOOR + DRONE_PRICE - 1;
    mount();
    await openShipyard();
    const buy = await screen.findByRole<HTMLButtonElement>("button", { name: "Below the cash floor" });
    expect(buy.disabled).toBe(true);
    expect(buy.title).toBe("Below the reserve floor");
    const line = screen.getByRole("status");
    expect(line.textContent).toBe(
      `It would leave ${formatNumber(FLOOR - 1)} credits, under the floor of ${formatNumber(FLOOR)}. Earn ${formatNumber(1)} more, or lower the floor in Knobs.`,
    );
    expect(within(line).getByRole("link", { name: "Knobs" }).getAttribute("href")).toBe(autopilotHref("knobs"));
    fireEvent.click(buy);
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
  });

  it("says what the price is against the credits when the purchase would leave a debt", async () => {
    credits = 1000;
    mount();
    await openShipyard();
    await screen.findByRole("button", { name: "Below the cash floor" });
    expect(screen.getByRole("status").textContent).toBe(
      `It costs ${formatNumber(DRONE_PRICE)}, more than the ${formatNumber(credits)} credits you have. The floor of ${formatNumber(FLOOR)} needs ${formatNumber(FLOOR + DRONE_PRICE - credits)} more.`,
    );
  });

  it("never says 'Below the cash floor' while the floor is unread: pending, failed, and the knob absent", async () => {
    credits = 0;
    let release: (knobs: Knob[]) => void = () => undefined;
    const held = new Promise<Knob[]>((resolve) => { release = resolve; });
    vi.mocked(automationService.getKnobs).mockReturnValueOnce(held);
    mount();
    await openShipyard();
    await waitFor(() => { expect(client.getQueryState(queryKeys.agent())?.status).toBe("success"); });
    expect(buyButton().disabled).toBe(true);
    expect(buyButton().title).toBe("Checking the reserve floor…");
    expect(fact(floorLabel)).toBe("Checking…");
    expect(screen.queryByText(/Below the cash floor/)).toBeNull();
    await act(async () => { release([knob(FLOOR)]); await held; });
    expect(await screen.findByRole("button", { name: "Below the cash floor" })).toBeTruthy();
    cleanup();

    vi.mocked(automationService.getKnobs).mockRejectedValue(new Error("knobs down"));
    mount();
    await openShipyard();
    await settled(queryKeys.knobs());
    await waitFor(() => { expect(buyButton().title).toBe("Could not read the reserve floor"); });
    expect(buyButton().disabled).toBe(true);
    expect(fact(floorLabel)).toBe("Could not read");
    expect(screen.queryByText(/Below the cash floor/)).toBeNull();
    cleanup();

    vi.mocked(automationService.getKnobs).mockResolvedValue([{ ...knob(FLOOR), name: "some.other" }]);
    mount();
    await openShipyard();
    await settled(queryKeys.knobs());
    await waitFor(() => { expect(buyButton().title).toBe("Could not read the reserve floor"); });
    expect(buyButton().disabled).toBe(true);
    expect(fact(floorLabel)).toBe("Could not read");
    expect(screen.queryByText(/Below the cash floor/)).toBeNull();
  });

  it("shows — for the credits after and disables Buy while the credits are unread", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(agentService.getAgent).mockImplementation(async () => { await held; return { credits: 9000 } as never; });
    mount();
    await openShipyard();
    await settled(queryKeys.knobs());
    expect(fact("Credits after")).toBe("—");
    expect(buyButton().disabled).toBe(true);
    expect(buyButton().title).toBe("Checking your credits…");
    await act(async () => { release(); await held; });
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    expect(fact("Credits after")).toBe(formatNumber(9000 - DRONE_PRICE));
  });
});

describe("ShipyardSection, who may buy", () => {
  beforeEach(() => { yardData = pricedYard; });

  it("signed out: the types and the floor show, Buy says to log in, for a priced type and an unpriced one alike", async () => {
    floor = 1000;
    mount(false, false);
    await openShipyard();
    await settled(queryKeys.knobs());
    expect(fact(floorLabel)).toBe(formatNumber(floor));
    expect(buyButton().disabled).toBe(true);
    expect(buyButton().title).toBe(LOG_IN_REASON);
    expect(agentService.getAgent).toHaveBeenCalledWith();
    expect(fact("Credits after")).not.toBe("—"); // the credits read is public: a visitor sees the arithmetic too
    cleanup();

    yardData = shipyard;
    mount(false, false);
    await openShipyard();
    fireEvent.click(await row(/Probe/));
    expect(buyButton().title).toBe(LOG_IN_REASON);
  });

  it("a yard that is not stored (a miss, 401) says Not stored yet, with no sign-in text, and is not retried", async () => {
    vi.mocked(navigationService.getShipyard).mockRejectedValue(new NotStoredError(401));
    mount(false, false);
    openTab();
    expect(await screen.findByText(NOT_STORED_NOTE)).toBeTruthy();
    expect(screen.queryByText(/Sign in/)).toBeNull();
    expect(navigationService.getShipyard).toHaveBeenCalledTimes(1);
  });

  it("shows another failure's own message, and keeps a list that is on screen through a failed refetch", async () => {
    mount();
    await openShipyard();
    vi.mocked(navigationService.getShipyard).mockRejectedValue(new Error("yard down"));
    await act(async () => { await client.refetchQueries({ queryKey: queryKeys.shipyard(YARD) }); });
    expect(client.getQueryState(queryKeys.shipyard(YARD))?.status).toBe("error");
    expect(screen.queryByText("yard down")).toBeNull();
    expect(screen.getByRole("button", { name: /Mining drone/ })).toBeTruthy();
    cleanup();

    mount();
    openTab();
    await screen.findByText("yard down", undefined, { timeout: 4000 });
    // A failed yard read is only its message: no types, no Buy, no alert, no purchase.
    expect(screen.queryByRole("button", { name: /Mining drone|Probe|^Buy|Confirm/ })).toBeNull();
    expect(alerts).toEqual([]);
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
  });

  it("says a new ship waits in the idle pool", async () => {
    mount();
    await openShipyard();
    expect(screen.getByText("The new ship joins the idle pool. The autopilot takes it from there when it needs one.")).toBeTruthy();
  });

  it("tells that buying needs a ship here only once the ships read answered and none is here and not in transit", async () => {
    const info = "Buying needs one of your ships at this waypoint. Nobody is: send one first.";
    const ship = (waypointSymbol: string, status: string) =>
      ({ symbol: "S-1", nav: { waypointSymbol, status, systemSymbol: SYSTEM } }) as never;
    let release: (ships: never[]) => void = () => undefined;
    const held = new Promise<never[]>((resolve) => { release = resolve; });
    vi.mocked(agentService.getShips).mockReturnValueOnce(held);
    mount();
    await openShipyard();
    await settled(queryKeys.agent());
    expect(screen.queryByText(info)).toBeNull();
    await act(async () => { release([]); await held; });
    expect(await screen.findByText(info)).toBeTruthy();
    // The info line never gates Buy.
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    cleanup();

    vi.mocked(agentService.getShips).mockResolvedValue([ship(YARD, "DOCKED")]);
    mount();
    await openShipyard();
    await settled(queryKeys.ships());
    expect(screen.queryByText(info)).toBeNull();
    cleanup();

    vi.mocked(agentService.getShips).mockResolvedValue([ship(YARD, "IN_TRANSIT")]);
    mount();
    await openShipyard();
    expect(await screen.findByText(info)).toBeTruthy();
  });
});

describe("ShipyardSection, the purchase", () => {
  beforeEach(() => { yardData = pricedYard; });

  it("keeps Buy disabled after a purchase until the agent has been read again, then enables it on the new balance", async () => {
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    credits = 1000;
    vi.mocked(agentService.getAgent).mockImplementation(async () => { await held; return { credits } as never; });
    fireEvent.click(buyButton());
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledTimes(1); });
    await waitFor(() => { expect(vi.mocked(agentService.getAgent)).toHaveBeenCalledTimes(2); });
    await waitFor(() => { expect(buyButton().title).toBe("A purchase is under way"); });
    expect(buyButton().disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Purchasing..." })).toBeTruthy();

    await act(async () => { release(); await held; });
    await waitFor(() => { expect(screen.queryByRole("button", { name: /Purchasing|Confirm/ })).toBeNull(); });
    expect(fact("Credits after")).toBe(formatNumber(1000 - DRONE_PRICE));
    expect(buyButton().disabled).toBe(false);
  });

  it("alerts with the error and keeps the confirmation open when the purchase fails", async () => {
    vi.mocked(agentService.purchaseShip).mockRejectedValue(new ApiError(400, "no funds"));
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(alerts).toEqual(["no funds"]); });
    // Confirm reads "Purchasing..." while the failed purchase's re-read runs.
    expect(await screen.findByRole("button", { name: "Confirm (3000cr)" })).toBeTruthy();
  });

  // A refused purchase (4xx: the game never ran it) stays pending until the agent was read again, as a successful one does,
  // and then gates Confirm on the new balance. A reply with no clear answer holds Buy instead: see the hold describe below.
  const failedReplyKeepsBuyShut = async (reserveFloor: number, creditsAfterReply: number) => {
    floor = reserveFloor;
    vi.mocked(agentService.purchaseShip).mockRejectedValue(new ApiError(409, "gateway timeout"));
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    credits = creditsAfterReply;
    vi.mocked(agentService.getAgent).mockImplementation(async () => { await held; return { credits } as never; });
    fireEvent.click(buyButton());
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(alerts).toEqual(["gateway timeout"]); });
    await waitFor(() => { expect(vi.mocked(agentService.getAgent)).toHaveBeenCalledTimes(2); });
    // A macrotask: a mutation that settled without waiting for the re-read has dropped `purchasing` by now.
    await act(() => new Promise((resolve) => { setTimeout(resolve, 0); }));
    expect(buyButton().title).toBe("A purchase is under way");
    expect(buyButton().disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Purchasing..." })).toBeTruthy();

    await act(async () => { release(); await held; });
    return await screen.findByRole<HTMLButtonElement>("button", { name: "Confirm (3000cr)" });
  };

  it("keeps Buy disabled after a refused purchase (4xx) until the agent has been read again, then gates Confirm on the new balance", async () => {
    const confirm = await failedReplyKeepsBuyShut(0, 1000);
    expect(confirm.disabled).toBe(true);
    expect(confirm.title).toBe("Not enough credits");
  });

  it("keeps Buy disabled after a refused purchase (4xx), then labels it below the cash floor on the new balance", async () => {
    await failedReplyKeepsBuyShut(2000, 4000);
    expect(buyButton("Below the cash floor").disabled).toBe(true);
    expect(buyButton("Below the cash floor").title).toBe("Below the reserve floor");
  });

  it("a purchase under way at one yard disables Buy at the other yard", async () => {
    waypoints = [waypoint(YARD, ["SHIPYARD"]), waypoint(OTHER_YARD, ["SHIPYARD"])];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(agentService.purchaseShip).mockImplementation(async () => { await held; return {} as never; });
    const view = mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledTimes(1); });

    view.rerender(tree(true, true, OTHER_YARD));
    await openShipyard();
    await waitFor(() => { expect(buyButton().title).toBe("A purchase is under way"); });
    expect(buyButton().disabled).toBe(true);
    await act(async () => { release(); await held; });
  });
});

describe("ShipyardSection, what the choice and an open Confirm survive", () => {
  beforeEach(() => { yardData = pricedYard; });

  const openConfirm = async () => {
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    return screen.findByRole<HTMLButtonElement>("button", { name: /Confirm \(/ });
  };

  it("disables an open Confirm when the credits drop below the price", async () => {
    mount();
    const confirm = await openConfirm();
    expect(confirm.disabled).toBe(false);
    act(() => { client.setQueryData(queryKeys.agent(), { credits: DRONE_PRICE - 1 }); });
    await waitFor(() => { expect(confirm.disabled).toBe(true); });
    expect(confirm.title).toBe("Not enough credits");
  });

  it("disables an open Confirm with the scope reason when fleet:control is lost, and clicking it buys nothing", async () => {
    const view = mount();
    const confirm = await openConfirm();
    expect(confirm.disabled).toBe(false);
    view.rerender(tree(false, true, YARD));
    await waitFor(() => { expect(confirm.disabled).toBe(true); });
    expect(confirm.title).toBe(NO_CONTROL_SCOPE_REASON);
    fireEvent.click(confirm);
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
  });

  it("closes an open Confirm when another type is picked", async () => {
    mount();
    await openConfirm();
    fireEvent.click(await row(/Probe/));
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Probe" })).toBeTruthy();
  });

  it("closes an open Confirm when the yard is switched, and shows the other yard", async () => {
    waypoints = [waypoint(YARD, ["SHIPYARD"]), waypoint(OTHER_YARD, ["SHIPYARD"])];
    const view = mount();
    await openConfirm();
    view.rerender(tree(true, true, OTHER_YARD));
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
    expect(navigationService.getShipyard).not.toHaveBeenCalledWith(OTHER_YARD, "tok"); // a new pick starts on Map: the yard is read when its row opens
    openTab();
    await waitFor(() => { expect(vi.mocked(navigationService.getShipyard)).toHaveBeenCalledWith(OTHER_YARD, "tok"); });
  });

  it("keeps the chosen type through a refetch while it is listed", async () => {
    mount();
    await openShipyard();
    fireEvent.click(await row(/Probe/));
    act(() => {
      client.setQueryData(queryKeys.shipyard(YARD), {
        shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }, { type: "SHIP_LIGHT_HAULER" }],
        ships: [{ type: "SHIP_PROBE", purchasePrice: 800 }],
      });
    });
    await row(/Light hauler/);
    expect(screen.getByRole("heading", { name: "Probe" })).toBeTruthy();
  });

  it("falls back to the first type, and closes Confirm, when the chosen type vanishes on a refetch", async () => {
    mount();
    await openShipyard();
    fireEvent.click(await row(/Probe/));
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    await screen.findByRole("button", { name: "Confirm (800cr)" });

    act(() => {
      client.setQueryData(queryKeys.shipyard(YARD), {
        shipTypes: [{ type: "SHIP_MINING_DRONE" }],
        ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: DRONE_PRICE }],
      });
    });
    await waitFor(() => { expect(screen.getByRole("heading", { name: "Mining drone" })).toBeTruthy(); });
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Probe/ })).toBeNull();
  });
});

describe("ShipyardSection, the hold after a purchase with no clear answer", () => {
  type CopyStatus = Awaited<ReturnType<typeof agentService.getCopyStatus>>;
  const T0 = new Date("2026-12-21T12:00:00Z");
  const MARGIN = 135_000;
  const SEC = 1000;
  beforeEach(() => {
    yardData = pricedYard;
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(T0);
  });

  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const copyReads = () => vi.mocked(agentService.getCopyStatus).mock.calls.length;
  const status = (lastReconciledAt: string | null) => ({ lastReconciledAt }) as unknown as CopyStatus;
  const startPurchase = async () => {
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
  };
  /** A purchase that fails with `err`, ending in the held state. */
  const failWith = async (err: Error) => {
    vi.mocked(agentService.purchaseShip).mockRejectedValue(err);
    const view = mount();
    await startPurchase();
    await waitFor(() => { expect(buyButton().title).toBe(HELD_REASON); });
    return view;
  };

  it.each<[string, Error]>([
    ["a 504", new ApiError(504, "gateway timeout")],
    ["a 500", new ApiError(500, "boom")],
    ["a write timeout", new WriteTimeoutError()],
    ["a thrown fetch error", new TypeError("Failed to fetch")],
  ])("%s holds Buy and closes Confirm, at this yard and at another", async (_name, err) => {
    waypoints = [waypoint(YARD, ["SHIPYARD"]), waypoint(OTHER_YARD, ["SHIPYARD"])];
    const view = await failWith(err);
    expect(buyButton().disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Confirm|Purchasing/ })).toBeNull();
    expect(alerts).toHaveLength(1);

    view.rerender(tree(true, true, OTHER_YARD));
    await openShipyard();
    expect(buyButton().title).toBe(HELD_REASON);
    expect(buyButton().disabled).toBe(true);
  });

  it("a 4xx and a success set no hold", async () => {
    vi.mocked(agentService.purchaseShip).mockRejectedValueOnce(new ApiError(400, "no funds"));
    mount();
    await startPurchase();
    // No DOM change to wake waitFor (its interval is faked here): let the timers run.
    await advance(SEC);
    expect(alerts).toEqual(["no funds"]);
    expect(buyButton().title).toBeFalsy();
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await advance(SEC);
    expect(agentService.purchaseShip).toHaveBeenCalledTimes(2);
    await waitFor(() => { expect(screen.queryByRole("button", { name: /Confirm|Purchasing/ })).toBeNull(); });
    expect(buyButton().title).toBeFalsy();
    expect(buyButton().disabled).toBe(false);
  });

  it("a failure after the panel was closed still holds Buy when it is opened again", async () => {
    let fail: (e: Error) => void = () => undefined;
    vi.mocked(agentService.purchaseShip).mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    const view = mount();
    await startPurchase();
    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledTimes(1); });
    view.unmount();
    await act(async () => { fail(new ApiError(502, "bad gateway")); await Promise.resolve(); });
    render(tree(true, true, YARD));
    await openShipyard();
    await waitFor(() => { expect(buyButton().title).toBe(HELD_REASON); });
  });

  it("a hold in sessionStorage from before a reload keeps Buy shut", async () => {
    window.sessionStorage.setItem("purchaseHoldFailedAt", String(Date.now()));
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().title).toBe(HELD_REASON); });
    expect(buyButton().disabled).toBe(true);
  });

  it("reads the copy status never without a failure, and never before failure + margin", async () => {
    mount();
    await openShipyard();
    await advance(10 * 60 * SEC);
    expect(copyReads()).toBe(0);
    resetPurchaseHold();

    cleanup();
    await failWith(new ApiError(503, "down"));
    await advance(MARGIN - 5 * SEC);
    expect(copyReads()).toBe(0);
    expect(buyButton().title).toBe(HELD_REASON);
  });

  it("releases only after a changed reconcile time and an agent read that started after it, then stops reading", async () => {
    floor = 2000;
    credits = 9000;
    await failWith(new ApiError(504, "gateway timeout"));
    await advance(MARGIN + 25 * SEC);
    expect(copyReads()).toBeGreaterThanOrEqual(1);
    // The same time again: a reconcile that settled before the margin proves nothing.
    await advance(60 * SEC);
    expect(buyButton().title).toBe(HELD_REASON);

    // A reconcile settles after the margin, and the purchase has landed: the next agent read is the new balance.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(agentService.getCopyStatus).mockImplementation(() => {
      credits = 4000;
      vi.mocked(agentService.getAgent).mockImplementation(async () => { await gate; return { credits } as never; });
      return Promise.resolve(status("T1"));
    });
    await advance(20 * SEC);
    expect(buyButton().title).toBe(HELD_REASON);
    expect(fact("Credits after")).toBe(formatNumber(9000 - DRONE_PRICE));

    await act(async () => { release(); await gate; });
    await waitFor(() => { expect(buyButton("Below the cash floor").title).toBe("Below the reserve floor"); });
    expect(fact("Credits after")).toBe(formatNumber(4000 - DRONE_PRICE));

    const after = copyReads();
    await advance(60 * SEC);
    expect(copyReads()).toBe(after);
  });

  it("stays held through a copy status cached before the failure, a failed read and a null reconcile time", async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(queryKeys.copyStatus(), status("OLD"));
    vi.mocked(agentService.purchaseShip).mockRejectedValue(new ApiError(504, "gateway timeout"));
    render(tree(true, true, YARD));
    await startPurchase();
    await waitFor(() => { expect(buyButton().title).toBe(HELD_REASON); });

    const script = [new Error("down"), status(null), status("A"), new Error("down"), status(null), status("A")];
    vi.mocked(agentService.getCopyStatus).mockImplementation(() => {
      const next = script.shift();
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(next ?? status("A"));
    });
    await advance(MARGIN + 25 * SEC);
    for (let i = 0; i < 6; i++) await advance(20 * SEC);
    expect(copyReads()).toBeGreaterThanOrEqual(6);
    expect(buyButton().title).toBe(HELD_REASON);
  });
});

describe("ShipyardSection, the list and the card (meta#402)", () => {
  const list = () => screen.getByRole("region", { name: "Ship types" });
  const card = () => screen.getByRole("region", { name: /card$/ });

  it("draws the list and the card as siblings in one frame; a row is a name and a price, no sprite and no supply", async () => {
    yardData = {
      shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }],
      ships: [{ type: "SHIP_MINING_DRONE", purchasePrice: 3000, supply: "ABUNDANT" }],
    };
    mount();
    await openShipyard();
    expect(list().parentElement).toBe(card().parentElement);
    expect(list().compareDocumentPosition(card()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(list().contains(card())).toBe(false);
    const drone = await row(/Mining drone/);
    expect(list().contains(drone)).toBe(true);
    expect(drone.querySelector("svg")).toBeNull();
    expect(within(drone).queryByText(/abundant/i)).toBeNull();
    expect(within(drone).getByText(formatNumber(DRONE_PRICE))).toBeTruthy();
    // The card keeps the supply, as a fact.
    expect(within(card()).getByText("Supply").nextElementSibling?.textContent).toBe("ABUNDANT");
    expect(within(card()).getByRole("heading", { name: "Mining drone" })).toBeTruthy();
  });

  it("sends nothing on a pick, on Buy or on a switch of the tool: one purchaseShip call, on Confirm only", async () => {
    yardData = pricedYard;
    mount();
    await openShipyard();
    fireEvent.click(await row(/Probe/));
    fireEvent.click(await row(/Mining drone/));
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    const confirm = await screen.findByRole("button", { name: "Confirm (3000cr)" });
    fireEvent.click(screen.getByRole("button", { name: /^Map/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Shipyard/ }));
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledTimes(1); });
  });

  it("a yard with no price for us lists every type with —, the card says to dock a ship, on the button and in a line, with the note", async () => {
    yardData = { shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }] };
    mount();
    openTab();
    const rows = [await row(/Mining drone/), await row(/Probe/)];
    for (const r of rows) expect(within(r).getByText("—")).toBeTruthy();
    expect(buyButton().title).toBe("Dock a ship here to see price & buy");
    expect(within(card()).getByText("Dock a ship here to see price & buy").tagName).toBe("P");
    expect(within(card()).getByText(UNPRICED_NOTE)).toBeTruthy();
  });

  it("shows the unpriced note on the card whichever type is chosen", async () => {
    yardData = shipyard;
    mount();
    await openShipyard();
    expect(within(card()).getByText(UNPRICED_NOTE)).toBeTruthy();
    fireEvent.click(await row(/Probe/));
    expect(within(card()).getByText(UNPRICED_NOTE)).toBeTruthy();
  });
});

describe("ShipyardSection, every disabled control says why in a line under the buttons (meta#402)", () => {
  beforeEach(() => { yardData = pricedYard; });

  /** The plain line under Buy: the card's `<p>` with the reason, after the Buy button, with no role of its own. */
  const reasonLine = (reason: string) => {
    const line = within(screen.getByRole("region", { name: /card$/ })).getByText(reason);
    expect(line.tagName).toBe("P");
    expect(line.getAttribute("role")).toBeNull();
    expect(buyButton().compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    return line;
  };
  const buyReason = () => {
    expect(buyButton().disabled).toBe(true);
    const title = buyButton().title;
    expect(title).not.toBe("");
    reasonLine(title);
    return title;
  };

  it("signed out and without fleet:control", async () => {
    mount(false, false);
    await openShipyard();
    expect(buyReason()).toBe(LOG_IN_REASON);
    cleanup();
    mount(false);
    await openShipyard();
    expect(buyReason()).toBe(NO_CONTROL_SCOPE_REASON);
  });

  it("an unpriced type", async () => {
    yardData = shipyard;
    mount();
    await openShipyard();
    fireEvent.click(await row(/Probe/));
    expect(buyReason()).toBe("Dock a ship here to see price & buy");
  });

  it("an unread floor (pending, failed) and unread credits", async () => {
    floor = 1000;
    let release: (knobs: Knob[]) => void = () => undefined;
    const held = new Promise<Knob[]>((resolve) => { release = resolve; });
    vi.mocked(automationService.getKnobs).mockReturnValueOnce(held);
    mount();
    await openShipyard();
    await waitFor(() => { expect(client.getQueryState(queryKeys.agent())?.status).toBe("success"); });
    expect(buyReason()).toBe("Checking the reserve floor…");
    await act(async () => { release([knob(floor)]); await held; });
    cleanup();

    vi.mocked(automationService.getKnobs).mockRejectedValue(new Error("knobs down"));
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().title).toBe("Could not read the reserve floor"); });
    expect(buyReason()).toBe("Could not read the reserve floor");
    cleanup();

    vi.mocked(automationService.getKnobs).mockImplementation(() => Promise.resolve([knob(floor)]));
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    vi.mocked(agentService.getAgent).mockImplementation(async () => { await gate; return { credits: 9000 } as never; });
    mount();
    await openShipyard();
    await settled(queryKeys.knobs());
    expect(buyReason()).toBe("Checking your credits…");
    await act(async () => { open(); await gate; });
  });

  it("a purchase under way", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(agentService.purchaseShip).mockImplementation(async () => { await held; return {} as never; });
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(buyButton().title).toBe("A purchase is under way"); });
    expect(buyReason()).toBe("A purchase is under way");
    await act(async () => { release(); await held; });
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
  });

  it("a hold", async () => {
    window.sessionStorage.setItem("purchaseHoldFailedAt", String(Date.now()));
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().title).toBe(HELD_REASON); });
    expect(buyReason()).toBe(HELD_REASON);
  });

  it("below the floor: the amount sentence is the line, with no second line of the reason", async () => {
    floor = 5000;
    credits = 5000 + DRONE_PRICE - 1;
    mount();
    await openShipyard();
    const buy = await screen.findByRole<HTMLButtonElement>("button", { name: "Below the cash floor" });
    expect(buy.title).toBe("Below the reserve floor");
    expect(screen.getByRole("status").textContent).toContain("Earn 1 more");
    expect(screen.queryByText("Below the reserve floor")).toBeNull();
    expect(buy.compareDocumentPosition(screen.getByRole("status")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("not enough credits with the floor at 0: Buy stays enabled, an open Confirm is disabled and its line says so", async () => {
    credits = 100;
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    const confirm = await screen.findByRole<HTMLButtonElement>("button", { name: "Confirm (3000cr)" });
    expect(confirm.disabled).toBe(true);
    expect(confirm.title).toBe("Not enough credits");
    expect(buyButton().disabled).toBe(false);
    reasonLine("Not enough credits");
  });

  it("an enabled Buy with Confirm closed has no line, even when Confirm would be shut for too few credits", async () => {
    credits = 100;
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    const card = screen.getByRole("region", { name: /card$/ });
    expect(within(card).queryByText(/Not enough credits|Checking|Could not read|Log in|under way/)).toBeNull();
  });
});

describe("ShipyardSection, the fit as glyphs", () => {
  const glyphs = (label: string) =>
    [...(screen.getByText(label).nextElementSibling?.querySelectorAll("li") ?? [])].map((li) => [
      li.textContent,
      li.querySelector("svg")?.getAttribute("data-sprite") ?? null,
      li.querySelector("svg")?.getAttribute("aria-hidden") ?? null,
    ]);

  it("lists the fit of a priced type with a glyph before each name, and text alone for a part the art does not know", async () => {
    yardData = {
      shipTypes: [{ type: "SHIP_PROBE" }],
      ships: [
        {
          type: "SHIP_PROBE",
          purchasePrice: 100,
          reactor: { symbol: "REACTOR_SOLAR_I", name: "Solar Reactor I" },
          engine: { symbol: "ENGINE_IMPULSE_DRIVE_I", name: "Impulse Drive I", speed: 3 },
          modules: [{ symbol: "MODULE_CARGO_HOLD_II", name: "Cargo Hold II" }, { symbol: "MODULE_NEW_I", name: "New Box" }],
          mounts: [],
        },
      ],
    };
    mount();
    openTab();
    await row(/Probe/);
    expect(glyphs("Reactor")).toEqual([["Solar Reactor I", partSpriteId("REACTOR_SOLAR_I"), "true"]]);
    expect(glyphs("Engine")).toEqual([["Impulse Drive I · speed 3", partSpriteId("ENGINE_IMPULSE_DRIVE_I"), "true"]]);
    expect(glyphs("Modules")).toEqual([
      ["Cargo Hold II", partSpriteId("MODULE_CARGO_HOLD_II"), "true"],
      ["New Box", null, null],
    ]);
    expect(fact("Mounts")).toBe("None");
  });
});
