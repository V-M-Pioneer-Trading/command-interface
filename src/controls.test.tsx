import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { fleetEarnings, shipEarnings, contractEarnings } from "./testing/earnings";
import { agentService } from "./api/agentService";
import { LOG_IN_REASON, SCOPE_FLEET_CONTROL, type Operator } from "./context/OperatorContext";
import { queryKeys } from "./hooks/queryKeys";
import { installMapSize, uninstallMapSize } from "./testing/mapSize";
import { installWorld, mountApp, MARKET_WP, SHIPS, type Autopilot, type Seen, type WorldOptions } from "./testing/visitorWorld";

vi.mock("@clerk/clerk-react", () => ({
  useSignIn: () => ({ isLoaded: true, signIn: { firstFactorVerification: { status: "idle" } } }),
  useSignUp: () => ({ isLoaded: true, signUp: {}, setActive: () => undefined }),
  useUser: () => ({ user: null }),
}));

// Every call that changes something is a write call site in src/api/*.ts (POST, PUT, PATCH, DELETE on the generated
// client). A signed-out visitor sees each one's control drawn and disabled with "Log in to do this", and a click sends
// nothing (meta#199). The call sites are read from the source; a new one with no entry below fails the first test.
const sources = import.meta.glob(["./api/*.ts", "!./api/*.test.ts"], { query: "?raw", import: "default", eager: true });
const WRITE = /client\.(POST|PUT|PATCH|DELETE)\(\s*[`"]([^`"]+)[`"]/g;
const callSites = Object.values(sources)
  .flatMap((text) => [...String(text).matchAll(WRITE)].map((m) => `${m[1] ?? ""} ${m[2] ?? ""}`))
  .sort();

/** One control: the screen it is on, the state that screen is in, and how to find it (each element found must be disabled). */
interface Control {
  hash: string;
  autopilot?: Autopilot;
  world?: WorldOptions;
  /** What a visitor does to reach it (a tab, a menu, a pick). */
  reach?: () => Promise<void> | void;
  find: () => Promise<HTMLElement[]> | HTMLElement[];
}

const nth = <T,>(list: T[], index: number): T => {
  const item = list.at(index);
  if (item === undefined) throw new Error(`no element at ${String(index)}`);
  return item;
};
const button = async (name: string | RegExp): Promise<HTMLElement[]> => [await screen.findByRole("button", { name })];
const lastButton = async (name: string | RegExp): Promise<HTMLElement[]> => [nth(await screen.findAllByRole("button", { name }), -1)];
const click = async (name: string | RegExp) => { fireEvent.click(await screen.findByRole("button", { name })); };
const clickIn = async (list: string, index: number) => {
  const items = within(await screen.findByLabelText(list)).getAllByRole("button");
  fireEvent.click(nth(items, index));
};
/** Pick a job in the Work tool's list (the card opens on Mine). */
const pickJob = (name: RegExp) => async () => { fireEvent.click(within(await screen.findByRole("list", { name: "Jobs" })).getByRole("button", { name })); };
/** The Contracts list: each contract of the world is a row, and its controls are on the card of the picked one. */
const pickContract = (id: string) => async () => {
  const list = await screen.findByRole("list", { name: "Contracts now" });
  fireEvent.click(within(list).getByRole("button", { name: new RegExp(id) }));
};
const AUTOPILOT_MENU = /^Autopilot ·/;
const menuEntry = (autopilot: Autopilot, name: string | RegExp): Control => ({
  hash: "#/overview",
  autopilot,
  reach: () => click(AUTOPILOT_MENU),
  find: () => button(name),
});
/** The Cargo tool's ticket opens on a picked good: the hold's ore, a row of the one list. */
const pickGood = async () => {
  const row = (await screen.findByText("IRON_ORE")).closest("button");
  if (row === null) throw new Error("the ore is not a row of the cargo list");
  fireEvent.click(row);
};
const cargoTicket = async () => { await click(/^Cargo/); await pickGood(); };
const survey = {
  signature: "sig",
  symbol: "S-2-survey",
  deposits: [{ symbol: "IRON_ORE" }],
  expiration: "2099-01-01T00:00:00.000Z",
  size: "SMALL",
};
/** The System map's ship panel: the ship picked from the Ships tab, and a course set by a press on a waypoint of the map. */
const pickShip = (symbol: string) => async () => {
  await click("Ships");
  await click(new RegExp(`^${symbol}`));
};
/** The System map's waypoint panel of X1-A-C3 (a market and a shipyard) on its Shipyard tab. */
const pickYard = async () => {
  await click(/^Waypoints/);
  await click(/C3/);
  fireEvent.click(await screen.findByRole("button", { name: /^Shipyard/ }));
};
const pickShipWithCourse = (symbol: string) => async () => {
  await pickShip(symbol)();
  fireEvent.click(await screen.findByRole("button", { name: /X1-A-B2/ }));
};
/** The Ship screen's Fly map: a click on a place other than the ship's own sets the course, and the bar draws Fly there and the flight mode. */
const pickOnFlyMap = async () => { fireEvent.click(await screen.findByRole("button", { name: /^X1-A-B2 · / })); };
/** The Ship screen's Fly map on "Other systems", the far system picked: its bar draws the way chooser and the go button. */
const pickFarSystem = async () => {
  await click("Other systems");
  fireEvent.click(await screen.findByRole("button", { name: /^X1-FAR/ }));
};
/** The same, with the Warp way chosen (the first button named Warp is the chooser's, the go button comes after it). */
const pickFarSystemByWarp = async () => {
  await pickFarSystem();
  fireEvent.click(nth(await screen.findAllByRole("button", { name: "Warp" }), 0));
};
const DISARMED: Autopilot = { status: "disarmed", mode: null };
const ARMED: Autopilot = { status: "armed", mode: "shadow" };
const PAUSED: Autopilot = { status: "paused", mode: "shadow" };
const LIVE: Autopilot = { status: "armed", mode: "live" };
const PAUSED_LIVE: Autopilot = { status: "paused", mode: "live" };
const FLEET_PICK = async () => { fireEvent.click(await screen.findByLabelText("Select all shown ships")); };

/** One entry per write call site (several controls where more than one screen sends it). */
const CONTROLS: Record<string, Control[]> = {
  // "Ships that work on it" on a system's Construction tab (meta#590): every block of the group.
  "PUT /api/automation/v1/construction/{systemSymbol}/ships": [{ hash: "#/system/X1-A", world: { building: true }, reach: () => click(/^Construction · /), find: async () => within(await screen.findByRole("group", { name: "Ships that work on it" })).getAllByRole("button") }],
  "POST /api/agent/v1/copy/reconcile": [{ hash: "#/overview", reach: () => click(/services/), find: () => button("Reconcile with the game") }],
  "POST /api/agent/v1/contracts/{contractId}/accept": [
    { hash: "#/contracts", reach: pickContract("OFF00001"), find: () => button("Accept") },
    // An offer whose decision is `accepted` (the press landed, the list is refreshing): a visitor still reads the log-in text.
    { hash: "#/contracts", world: { acceptedRow: true }, reach: pickContract("OFF00001"), find: () => button("Accept") },
  ],
  "POST /api/agent/v1/ships/{shipSymbol}/purchase": [{ hash: "#/ship/S-1/cargo", reach: pickGood, find: () => button("Buy") }],
  "POST /api/agent/v1/ships/{shipSymbol}/sell": [{ hash: "#/ship/S-1", reach: cargoTicket, find: async () => [...(await button("Sell")), ...(await button(/^Sell 1 IRON_ORE/))] }],
  "POST /api/agent/v1/contracts/{contractId}/fulfill": [{ hash: "#/contracts", reach: pickContract("RUN00001"), find: () => button("Fulfill") }],
  "POST /api/agent/v1/ships/purchase": [{ hash: "#/system/X1-A", reach: pickYard, find: () => button("Buy") }],

  "POST /api/automation/v1/autopilot/arm": [
    menuEntry(DISARMED, "Arm…"),
    menuEntry(ARMED, "Go live…"),
    menuEntry(PAUSED, "Resume"),
    menuEntry(LIVE, "To shadow"),
    menuEntry(PAUSED_LIVE, "To shadow"),
  ],
  "POST /api/automation/v1/anomalies/acknowledge": [
    { hash: "#/autopilot/status", world: { problem: "open" }, find: () => button("Acknowledge") },
    { hash: "#/overview", world: { problem: "open" }, reach: () => click(/^Problems/), find: () => button("Acknowledge") },
  ],
  "POST /api/automation/v1/anomalies/unacknowledge": [
    { hash: "#/autopilot/status", world: { problem: "acknowledged" }, reach: async () => { await click("Acknowledged · 1"); await click(/^Error rate/); }, find: () => button("Open again") },
  ],
  "POST /api/automation/v1/autopilot/pause": [menuEntry(ARMED, "Pause")],
  "POST /api/automation/v1/autopilot/abort": [menuEntry(ARMED, "Abort")],
  "POST /api/automation/v1/autopilot/ships/{shipSymbol}/manual": [
    { hash: "#/ship/S-1", find: () => button("Take manual control") },
    { hash: "#/fleet", reach: FLEET_PICK, find: () => button(/^Take manual control \(/) },
  ],
  "POST /api/automation/v1/autopilot/ships/{shipSymbol}/autopilot": [
    { hash: "#/ship/S-4", find: () => button("Back to autopilot") },
    { hash: "#/fleet", reach: FLEET_PICK, find: () => button(/^Back to autopilot \(/) },
  ],
  "POST /api/automation/v1/autopilot/ships/{shipSymbol}/pin": [
    {
      hash: "#/fleet",
      reach: async () => { await FLEET_PICK(); await click(/^Replan these/); fireEvent.click(await screen.findByRole("radio", { name: /mining/i })); },
      find: () => button(/^Apply/),
    },
  ],
  // Assign (meta#485): in armed Shadow, on the Status tab's ship card and in the ship screen's task block.
  "POST /api/automation/v1/autopilot/ships/{shipSymbol}/cycle": [
    { hash: "#/autopilot/status", find: () => button("Assign") },
    { hash: "#/ship/S-1", find: () => button("Assign") },
  ],
  "POST /api/automation/v1/autopilot/ships/{shipSymbol}/unpin": [{ hash: "#/ship/S-2", find: () => button("Release") }],
  "POST /api/automation/v1/autopilot/contracts/{contractId}/accept": [{ hash: "#/contracts", reach: pickContract("OFF00002"), find: () => button("Accept anyway") }],
  // Ask for a new contract (meta#512): drawn only where the decisions read says a press would send the request.
  "POST /api/automation/v1/autopilot/contracts/negotiate": [{ hash: "#/contracts", world: { askable: true }, find: () => button("Assign") }],
  "POST /api/automation/v1/planner/replan": [{ hash: "#/autopilot/status", find: () => button("Replan now") }],
  "PUT /api/automation/v1/planner/knobs/{name}": [
    { hash: "#/autopilot/knobs", find: async () => [nth(await screen.findAllByRole("button", { name: "Save" }), 0)] },
    // Revert, on the card of the knob the world has a change of.
    {
      hash: "#/autopilot/knobs",
      reach: async () => { fireEvent.click(within(await screen.findByRole("region", { name: "Knob list" })).getByRole("button", { name: /credit\.reserveFloor/ })); },
      find: () => button(/^Revert to/),
    },
  ],

  "POST /api/fleet/v1/ships/{shipSymbol}/orbit": [
    { hash: "#/ship/S-1", find: () => button("Go to orbit") },
    { hash: "#/system/X1-A", reach: pickShip("S-1"), find: () => button("Go to orbit") },
  ],
  "POST /api/fleet/v1/ships/{shipSymbol}/dock": [
    { hash: "#/ship/S-2", find: () => button("Dock") },
    { hash: "#/system/X1-A", reach: pickShip("S-2"), find: () => button("Dock") },
  ],
  "POST /api/fleet/v1/ships/{shipSymbol}/navigate": [
    { hash: "#/ship/S-1", reach: pickOnFlyMap, find: () => button("Fly there") },
    // Fly there on the System map's ship panel. The fleet's Set course… dialog cannot open signed out: its button is the control.
    { hash: "#/system/X1-A", reach: pickShipWithCourse("S-1"), find: () => button("Fly there") },
    { hash: "#/fleet", reach: FLEET_PICK, find: () => button(/^Set course/) },
  ],
  // The go button is the last button of its name: the way chooser's block comes before it.
  "POST /api/fleet/v1/ships/{shipSymbol}/jump": [
    { hash: "#/ship/S-2", reach: pickFarSystem, find: () => lastButton("Jump") },
    // The map's ship panel still opens the Jump dialog.
    { hash: "#/system/X1-A", reach: pickShip("S-2"), find: () => button("Jump…") },
  ],
  // The re-read sits inside the Jump dialog, which a visitor cannot open: Jump… itself is the control (disabled, log-in text).
  // Only the map's ship panel opens that dialog now; the Ship screen's Fly bar has its own Jump button.
  "POST /api/navigation/v1/systems/{systemSymbol}/gate/refresh": [{ hash: "#/system/X1-A", reach: pickShip("S-2"), find: () => button("Jump…") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/warp": [
    { hash: "#/ship/S-2", reach: pickFarSystemByWarp, find: () => lastButton("Warp") },
    { hash: "#/system/X1-A", reach: pickShip("S-2"), find: () => button("Warp…") },
  ],
  "POST /api/fleet/v1/ships/{shipSymbol}/extract": [{ hash: "#/ship/S-2/work", find: async () => [nth(await screen.findAllByRole("button", { name: "Extract" }), 0)] }],
  "POST /api/fleet/v1/ships/{shipSymbol}/extract/survey": [{ hash: "#/ship/S-2/work", find: () => lastButton("Extract") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/survey": [{ hash: "#/ship/S-2/work", reach: pickJob(/^Survey/), find: () => button("Survey") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/construction/supply": [{ hash: "#/ship/S-1/cargo", world: { building: true }, reach: cargoTicket, find: () => button("Supply") }],
  "POST /api/navigation/v1/waypoints/{symbol}/construction/refresh": [{ hash: `#/system/X1-A/place/${MARKET_WP}`, world: { building: true }, find: () => button("Read again") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/jettison": [{ hash: "#/ship/S-1", reach: cargoTicket, find: () => button("Jettison") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/negotiate/contract": [
    { hash: "#/ship/S-1/work", reach: pickJob(/^Negotiate/), find: () => button("Negotiate contract") },
    { hash: "#/system/X1-A", reach: pickShip("S-1"), find: () => button("Negotiate contract") },
  ],
  "POST /api/fleet/v1/ships/{shipSymbol}/refuel": [{ hash: "#/ship/S-1", find: () => button("Refuel") }],
  // The second batch of hand actions (meta#344). S-2 carries the siphon, the sensor array and the refinery.
  "POST /api/fleet/v1/ships/{shipSymbol}/siphon": [{ hash: "#/ship/S-2/work", reach: pickJob(/^Siphon/), find: () => button("Siphon") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/refine": [{ hash: "#/ship/S-2/work", reach: pickJob(/^Refine/), find: () => button("Refine") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/scan/systems": [{ hash: "#/ship/S-2/work", reach: pickJob(/^Scan/), find: () => button("Scan systems") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/scan/waypoints": [{ hash: "#/ship/S-2/work", reach: pickJob(/^Scan/), find: () => button("Scan waypoints") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/scan/ships": [{ hash: "#/ship/S-2/work", reach: pickJob(/^Scan/), find: () => button("Scan ships") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/chart": [{ hash: "#/ship/S-1/work", reach: pickJob(/^Chart/), find: () => button("Chart") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/repair": [{ hash: "#/ship/S-3/parts", find: () => button("Repair…") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/scrap": [{ hash: "#/ship/S-3/parts", find: () => button("Scrap ship…") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/mounts/install": [
    { hash: "#/ship/S-3/parts", reach: async () => { await clickIn("Mounting points", 1); }, find: () => button("Install") },
  ],
  "POST /api/fleet/v1/ships/{shipSymbol}/mounts/remove": [
    { hash: "#/ship/S-3/parts", reach: async () => { await clickIn("Installed mounts", 0); }, find: () => button("Remove to hold") },
  ],
  "POST /api/fleet/v1/ships/{shipSymbol}/modules/install": [
    { hash: "#/ship/S-3/parts", reach: async () => { await click("Free"); }, find: () => button("Install") },
  ],
  "POST /api/fleet/v1/ships/{shipSymbol}/modules/remove": [
    { hash: "#/ship/S-3/parts", reach: async () => { await clickIn("Installed modules", 0); }, find: () => button("Remove to hold") },
  ],
  "POST /api/fleet/v1/contracts/{contractId}/deliver": [{ hash: "#/ship/S-1", reach: cargoTicket, find: () => button("Deliver") }],
  "PATCH /api/fleet/v1/ships/{shipSymbol}/nav": [{ hash: "#/ship/S-1", reach: pickOnFlyMap, find: () => button("Burn") }],
  "POST /api/fleet/v1/ships/{shipSymbol}/transfer": [{ hash: "#/ship/S-1", reach: cargoTicket, find: () => button("Transfer") }],
};

let seen: Seen[];
const OPERATOR: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (scope) => scope === SCOPE_FLEET_CONTROL,
};
// jsdom has no <dialog>.showModal (CLAUDE.md, traps): the replan dialog opens by setting `open`.
const dialog: Record<string, unknown> = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
const original = { showModal: dialog.showModal, close: dialog.close };
beforeEach(() => {
  vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([]));
  vi.spyOn(agentService, "getShipEarnings").mockResolvedValue(shipEarnings(true));
  vi.spyOn(agentService, "getContractEarnings").mockResolvedValue(contractEarnings());
  installMapSize();
  dialog.showModal = function (this: HTMLDialogElement) { this.open = true; };
  dialog.close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); };
});
afterEach(() => {
  cleanup();
  uninstallMapSize();
  dialog.showModal = original.showModal;
  dialog.close = original.close;
});

// An operator's two presses before the pending state has rendered (meta#466): one call.
describe("the autopilot menu sends one call for a double press (meta#535)", () => {
  it.each([
    ["To shadow", LIVE, "arm"],
    ["To shadow", PAUSED_LIVE, "arm"],
    ["Resume", PAUSED_LIVE, "arm"],
    ["Pause", LIVE, "pause"],
    ["Abort", LIVE, "abort"],
  ] as const)("%s (%j)", async (name, autopilot, path) => {
    seen = installWorld(autopilot);
    window.location.hash = "#/overview";
    mountApp(OPERATOR);
    await click(AUTOPILOT_MENU);
    const [el] = await button(name);
    if (el === undefined) throw new Error("no button");
    act(() => { el.click(); el.click(); });
    await vi.waitFor(() => { expect(seen.some((r) => r.method === "POST")).toBe(true); });
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(seen.filter((r) => r.method !== "GET").map((r) => `${r.method} ${r.path}`)).toEqual([`POST /api/automation/v1/autopilot/${path}`]);
  });
});

describe("every write call site has a control a visitor sees disabled (meta#199)", () => {
  it("lists exactly the write call sites in src/api", () => {
    expect(callSites.length).toBeGreaterThan(0);
    const unique = [...new Set(callSites)];
    expect(Object.keys(CONTROLS).sort()).toEqual(unique);
  });

  it.each(Object.entries(CONTROLS).flatMap(([site, controls]) => controls.map((c, i) => [`${site} #${String(i + 1)}`, c] as const)))(
    "%s: disabled with the log-in reason, a click sends nothing",
    async (_site, control) => {
      seen = installWorld(control.autopilot, control.world);
      window.location.hash = control.hash;
      const { client } = mountApp();
      client.setQueryData(queryKeys.surveys("S-2"), [survey]);
      expect(SHIPS.length).toBeGreaterThan(0);
      await control.reach?.();
      const found = await control.find();
      expect(found.length).toBeGreaterThan(0);
      const before = seen.length;
      for (const el of found) {
        expect((el as HTMLButtonElement).disabled).toBe(true);
        expect(el.getAttribute("title") ?? el.closest("[title]")?.getAttribute("title")).toBe(LOG_IN_REASON);
        fireEvent.click(el);
      }
      // Nothing was sent by the click: no request of any method after it.
      expect(seen.slice(before).filter((r) => r.method !== "GET")).toEqual([]);
      expect(seen.filter((r) => r.method !== "GET")).toEqual([]);
    },
  );
});
