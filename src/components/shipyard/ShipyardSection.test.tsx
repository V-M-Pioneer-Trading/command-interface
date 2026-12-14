import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertContext } from "../../context/AlertContext";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { agentService } from "../../api/agentService";
import { NOT_STORED_NOTE, NotStoredError } from "../../api/client";
import { automationService, type Knob } from "../../api/automationService";
import { navigationService, type Shipyard, type Waypoint } from "../../api/navigationService";
import { queryKeys } from "../../hooks/queryKeys";
import { autopilotHref, shipyardHref, useRoute } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { RESERVE_FLOOR_KNOB } from "../autopilot/knobCatalogue";
import { ShipyardSection } from "./ShipyardSection";
import { UNPRICED_NOTE } from "./yard";

// The Shipyard section with its services spied. The first describe holds the four pins that were written for the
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

const tree = (can: boolean, isSignedIn: boolean, symbol: string) => (
  <QueryClientProvider client={client}>
    <OperatorContext.Provider value={operator(can, isSignedIn)}>
      <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>
        <ShipyardSection symbol={symbol} />
      </AlertContext.Provider>
    </OperatorContext.Provider>
  </QueryClientProvider>
);

function mount(can = true, isSignedIn = true, symbol = YARD) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(tree(can, isSignedIn, symbol));
}

/** Mounts the section the way the frame does: the route decides which yard, so a switch link changes it. */
function Routed() {
  const route = useRoute();
  return route.kind === "shipyard" ? <ShipyardSection symbol={route.symbol} /> : null;
}

function mountRouted(symbol = YARD) {
  window.history.replaceState(null, "", shipyardHref(symbol));
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OperatorContext.Provider value={operator(true)}>
        <AlertContext.Provider value={{ alerts: [], pushAlert: (text) => { alerts.push(text); return 0; }, dismiss: () => undefined }}>
          <Routed />
        </AlertContext.Provider>
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
}

const row = (name: RegExp) => screen.findByRole<HTMLButtonElement>("button", { name });
const openShipyard = async () => {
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
  vi.spyOn(agentService, "purchaseShip").mockResolvedValue({} as never);
  vi.spyOn(automationService, "getKnobs").mockImplementation(() => Promise.resolve([knob(floor)]));
});

afterEach(() => {
  cleanup();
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
    expect(priced?.title).toBe("Sign in with fleet:control to buy ships");
    fireEvent.click(await row(/Probe/));
    const [unpriced] = screen.getAllByRole<HTMLButtonElement>("button", { name: "Buy" });
    expect(unpriced?.disabled).toBe(true);
    expect(unpriced?.title).toBe("Dock a ship here to see price & buy");
    expect(agentService.purchaseShip).not.toHaveBeenCalled();
  });
});

describe("ShipyardSection, a yard that lists only its types", () => {
  it("shows every type with — for price and supply, says why, and disables Buy with the reason", async () => {
    yardData = { shipTypes: [{ type: "SHIP_MINING_DRONE" }, { type: "SHIP_PROBE" }] };
    mount();
    const drone = await row(/Mining drone/);
    const probe = await row(/Probe/);
    // Two dashes in each row: the supply cell and the price cell.
    expect(within(drone).getAllByText("—")).toHaveLength(2);
    expect(within(probe).getAllByText("—")).toHaveLength(2);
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

  it("signed out: the types and the floor show, Buy says to sign in for a priced type and to dock for an unpriced one", async () => {
    floor = 1000;
    mount(false, false);
    await openShipyard();
    await settled(queryKeys.knobs());
    expect(fact(floorLabel)).toBe(formatNumber(floor));
    expect(buyButton().disabled).toBe(true);
    expect(buyButton().title).toBe("Sign in with fleet:control to buy ships");
    expect(agentService.getAgent).toHaveBeenCalledWith();
    expect(fact("Credits after")).not.toBe("—"); // the credits read is public: a visitor sees the arithmetic too
    cleanup();

    yardData = shipyard;
    mount(false, false);
    await openShipyard();
    fireEvent.click(await row(/Probe/));
    expect(buyButton().title).toBe("Dock a ship here to see price & buy");
  });

  it("a yard that is not stored (a miss, 401) says Not stored yet, with no sign-in text, and is not retried", async () => {
    vi.mocked(navigationService.getShipyard).mockRejectedValue(new NotStoredError(401));
    mount(false, false);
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
    await screen.findByText("yard down", undefined, { timeout: 4000 });
    // A failed yard read is only its message: no types, no Buy, no alert, no purchase.
    expect(screen.queryByRole("button", { name: /Mining drone|Probe|Buy|Confirm/ })).toBeNull();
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
    vi.mocked(agentService.purchaseShip).mockRejectedValue(new Error("no funds"));
    mount();
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(alerts).toEqual(["no funds"]); });
    // Confirm reads "Purchasing..." while the failed purchase's re-read runs.
    expect(await screen.findByRole("button", { name: "Confirm (3000cr)" })).toBeTruthy();
  });

  // The reply of a purchase that landed upstream can fail (gateway 5xx, timeout): the balance in the cache is then from
  // before it. The failed purchase must stay pending until the agent was read again, as a successful one does.
  const failedReplyKeepsBuyShut = async (reserveFloor: number, creditsAfterReply: number) => {
    floor = reserveFloor;
    vi.mocked(agentService.purchaseShip).mockRejectedValue(new Error("gateway timeout"));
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

  it("keeps Buy disabled after a failed purchase reply until the agent has been read again, then gates Confirm on the new balance", async () => {
    const confirm = await failedReplyKeepsBuyShut(0, 1000);
    expect(confirm.disabled).toBe(true);
    expect(confirm.title).toBe("Not enough credits");
  });

  it("keeps Buy disabled after a failed purchase reply, then labels it below the cash floor on the new balance", async () => {
    await failedReplyKeepsBuyShut(2000, 4000);
    expect(buyButton("Below the cash floor").disabled).toBe(true);
    expect(buyButton("Below the cash floor").title).toBe("Below the reserve floor");
  });

  it("a purchase under way at one yard disables Buy at the other yard", async () => {
    waypoints = [waypoint(YARD, ["SHIPYARD"]), waypoint(OTHER_YARD, ["SHIPYARD"])];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(agentService.purchaseShip).mockImplementation(async () => { await held; return {} as never; });
    mountRouted(YARD);
    await openShipyard();
    await waitFor(() => { expect(buyButton().disabled).toBe(false); });
    fireEvent.click(buyButton());
    fireEvent.click(await screen.findByRole("button", { name: "Confirm (3000cr)" }));
    await waitFor(() => { expect(agentService.purchaseShip).toHaveBeenCalledTimes(1); });

    fireEvent.click(screen.getByRole("link", { name: "H2" }));
    await waitFor(() => { expect(screen.getByText(`Shipyard · ${OTHER_YARD}`)).toBeTruthy(); });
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
    expect(confirm.title).toBe("Sign in with fleet:control to buy ships");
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
    mountRouted(YARD);
    await openConfirm();
    fireEvent.click(screen.getByRole("link", { name: "H2" }));
    await waitFor(() => { expect(screen.getByText(`Shipyard · ${OTHER_YARD}`)).toBeTruthy(); });
    expect(screen.queryByRole("button", { name: /Confirm/ })).toBeNull();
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

describe("ShipyardSection, the waypoint and the switch", () => {
  it("says the waypoint is not known, with a link back to the system, and reads no yard", async () => {
    waypoints = [waypoint(OTHER_YARD, ["SHIPYARD"])];
    mount();
    expect(await screen.findByText(`No waypoint ${YARD} known`)).toBeTruthy();
    expect(screen.getByRole("link", { name: `‹ ${SYSTEM}` }).getAttribute("href")).toBe("#/system/X1-A");
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
  });

  it("says a waypoint without the trait has no shipyard, offers the yard of the system, and never reads a yard", async () => {
    waypoints = [waypoint(YARD, ["MARKETPLACE"]), waypoint(OTHER_YARD, ["SHIPYARD"])];
    mount();
    expect(await screen.findByText(`${YARD} has no shipyard`)).toBeTruthy();
    await settled(queryKeys.systemWaypoints(SYSTEM));
    expect(screen.getByRole("link", { name: "H2" }).getAttribute("href")).toBe(shipyardHref(OTHER_YARD));
    expect(screen.getByRole("link", { name: `‹ ${SYSTEM}` })).toBeTruthy();
    expect(navigationService.getShipyard).not.toHaveBeenCalled();
  });

  it("says loading, not 'unknown', while the waypoints are on their way", async () => {
    let release: (r: never) => void = () => undefined;
    const held = new Promise<never>((resolve) => { release = resolve; });
    vi.mocked(navigationService.getSystemWaypoints).mockReturnValueOnce(held);
    mount();
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(screen.queryByText(/known/)).toBeNull();
    await act(async () => { release({ data: waypoints, total: 1 } as never); await held; });
    await openShipyard();
  });

  it("shows the failure of the waypoint read as its message, never 'unknown'", async () => {
    vi.mocked(navigationService.getSystemWaypoints).mockRejectedValue(new Error("map down"));
    mount();
    expect(await screen.findByText("map down", undefined, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText(/known/)).toBeNull();
  });

  it("two yards make two links by short symbol with encoded hrefs, the current one marked; one yard makes none", async () => {
    waypoints = [waypoint(OTHER_YARD, ["SHIPYARD"]), waypoint(YARD, ["SHIPYARD"])];
    mount();
    await openShipyard();
    const nav = screen.getByRole("navigation", { name: `Shipyards in ${SYSTEM}` });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["H1", "H2"]);
    expect(links.map((l) => l.getAttribute("href"))).toEqual([shipyardHref(YARD), shipyardHref(OTHER_YARD)]);
    expect(links.map((l) => l.getAttribute("aria-current"))).toEqual(["page", null]);
    cleanup();

    waypoints = [waypoint(YARD, ["SHIPYARD"])];
    mount();
    await openShipyard();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("shows the strip: back to the system, the waypoint and its type in words", async () => {
    mount();
    await openShipyard();
    expect(screen.getByRole("link", { name: `‹ ${SYSTEM}` }).getAttribute("href")).toBe("#/system/X1-A");
    expect(screen.getByText(`Shipyard · ${YARD}`)).toBeTruthy();
    expect(screen.getByText("Orbital station")).toBeTruthy();
  });
});
