import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  AUTOPILOT_TABS,
  BUILT_SECTIONS,
  SECTIONS,
  SHIP_TOOLS,
  autopilotHref,
  fleetHref,
  goBack,
  menuSectionOf,
  navigate,
  normalizeHash,
  parseHash,
  replaceRoute,
  sectionHref,
  navigateRoute,
  shipHref,
  systemHref,
  useRoute,
  type Route,
} from "./route";

const section = (s: (typeof SECTIONS)[number]): Route => ({ kind: "section", section: s });
const ship = (symbol: string): Route => ({ kind: "ship", symbol });
const system = (symbol: string): Route => ({ kind: "system", symbol });
const fleetAt = (waypoint: string): Route => ({ kind: "fleet", waypoint });
const autopilot = (tab: (typeof AUTOPILOT_TABS)[number]): Route => ({ kind: "autopilot", tab });

describe("parseHash", () => {
  it.each(["#/routes", "#/fleet/routes"])("%j → the Routes view of Fleet, never a waypoint, and the menu lights Fleet", (hash) => {
    expect(parseHash(hash)).toEqual({ kind: "routes" });
    expect(menuSectionOf(parseHash(hash))).toBe("fleet");
  });

  it.each([
    ["#/overview", section("overview")],
    ["#/fleet", section("fleet")],
    ["#/fleet/x", section("fleet")],
    
    ["#/trading", section("trading")],
    ["#/contracts", section("contracts")],
    ["", section("overview")],
    ["#", section("overview")],
    ["#/", section("overview")],
    ["#/nowhere", section("overview")],
    ["#/galaxy", section("overview")],
    ["#/fleetx", section("overview")],
    ["#overview", section("overview")],
    ["#/FLEET", section("overview")],
  ])("%j → section", (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });

  it.each([
    ["#/ship/AGENT-1", ship("AGENT-1")],
    ["#/ship/SH%2D1", ship("SH-1")],
    ["#/ship/A%2FB%20%231", ship("A/B #1")],
    ["#/ship/AGENT-1/anything", ship("AGENT-1")],
    ["#/ship/AGENT-1/", ship("AGENT-1")],
  ])("%j → ship", (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });

  it("reads #/ship/SH%2D1 as #/ship/SH-1", () => {
    expect(parseHash("#/ship/SH%2D1")).toEqual(parseHash("#/ship/SH-1"));
  });

  it.each(["#/ship", "#/ship/", "#/ship//x", "#/ship/%E0%A4%A", "#/shipx/AGENT-1"])("%j → Overview, never throws", (hash) => {
    expect(parseHash(hash)).toEqual(section("overview"));
  });

  it("round-trips shipHref, symbols with reserved characters included", () => {
    for (const symbol of ["AGENT-1", "A/B #1", "ü?x=1&y", "100%"]) {
      expect(parseHash(shipHref(symbol))).toEqual(ship(symbol));
    }
  });

  it.each([
    ["#/system/X1-PZ26", system("X1-PZ26")],
    ["#/system/X1%2DPZ26", system("X1-PZ26")],
    ["#/system/A%2FB%20%231", system("A/B #1")],
    ["#/system/X1-PZ26/anything", system("X1-PZ26")],
    ["#/system/X1-PZ26/", system("X1-PZ26")],
  ])("%j → system", (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });

  it.each(["#/system", "#/system/", "#/system//x", "#/system/%E0%A4%A", "#/systemx/X1-PZ26"])("%j → Overview, never throws", (hash) => {
    expect(parseHash(hash)).toEqual(section("overview"));
  });

  it("round-trips systemHref, symbols with reserved characters included", () => {
    for (const symbol of ["X1-PZ26", "A/B #1", "ü?x=1&y", "100%"]) {
      expect(parseHash(systemHref(symbol))).toEqual(system(symbol));
    }
  });

  it("a retired #/shipyard/<waypoint> link shows Overview like any unknown hash, a valid waypoint symbol included", () => {
    for (const hash of ["#/shipyard/X1-A-H1", "#/shipyard/X1%2DA%2DH1/anything", "#/shipyard", "#/shipyard/foo"]) {
      expect(parseHash(hash)).toEqual(section("overview"));
    }
  });

  it("opens a ship on a tool: #/ship/<symbol>/<tool> carries the tool, an absent or unknown one leaves the key out", () => {
    for (const tool of SHIP_TOOLS) expect(parseHash(`#/ship/S-1/${tool}`)).toEqual({ kind: "ship", symbol: "S-1", tool });
    expect(parseHash("#/ship/S-1/parts/more")).toEqual({ kind: "ship", symbol: "S-1", tool: "parts" });
    for (const hash of ["#/ship/S-1", "#/ship/S-1/", "#/ship/S-1/bogus", "#/ship/S-1/constructor"]) {
      const route = parseHash(hash);
      expect(route).toEqual(ship("S-1"));
      expect("tool" in route).toBe(false);
    }
    expect(parseHash("#/ship//systems")).toEqual(section("overview"));
  });

  it.each([
    ["#/fleet/X1-A-H1", fleetAt("X1-A-H1")],
    ["#/fleet/X1%2DA%2DH1/anything", fleetAt("X1-A-H1")],
  ])("%j → fleet filtered to a waypoint", (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });

  it.each(["#/fleet/", "#/fleet/foo", "#/fleet/X1-A", "#/fleet/%E0%A4%A"])("%j → the Fleet section, no filter", (hash) => {
    expect(parseHash(hash)).toEqual(section("fleet"));
  });

  it("round-trips fleetHref, symbols with reserved characters included", () => {
    for (const symbol of ["X1-A-H1", "A/B-C-#1"]) expect(parseHash(fleetHref(symbol))).toEqual(fleetAt(symbol));
  });

  it("the old tab values still open a tool: market and cargo open Cargo, systems opens Parts", () => {
    expect(parseHash("#/ship/S-1/market")).toEqual({ kind: "ship", symbol: "S-1", tool: "cargo" });
    expect(parseHash("#/ship/S-1/cargo")).toEqual({ kind: "ship", symbol: "S-1", tool: "cargo" });
    expect(parseHash("#/ship/S-1/systems")).toEqual({ kind: "ship", symbol: "S-1", tool: "parts" });
  });

  it("round-trips shipHref with a tool", () => {
    for (const tool of SHIP_TOOLS) expect(parseHash(shipHref("A/B #1", tool))).toEqual({ kind: "ship", symbol: "A/B #1", tool });
    expect(shipHref("S-1")).toBe("#/ship/S-1");
    expect(shipHref("S-1", "parts")).toBe("#/ship/S-1/parts");
  });

  it.each([
    ["#/autopilot/status", autopilot("status")],
    ["#/autopilot/knobs", autopilot("knobs")],
    ["#/autopilot/model", { kind: "autopilot", tab: "knobs", knobClass: "model" }],
    ["#/autopilot/model/x", { kind: "autopilot", tab: "knobs", knobClass: "model" }],
    ["#/autopilot/log", autopilot("log")],
    ["#/autopilot/log/x", autopilot("log")],
    ["#/autopilot", autopilot("status")],
    ["#/autopilot/", autopilot("status")],
    ["#/autopilot/nope", autopilot("status")],
    ["#/autopilot/KNOBS", autopilot("status")],
  ])("%j → autopilot, Status for no tab or an unknown one", (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });

  it("navigates back to the model hash of the Model class, and lights Autopilot for it", () => {
    navigateRoute(parseHash("#/autopilot/model"));
    expect(window.location.hash).toBe("#/autopilot/model");
    expect(menuSectionOf(parseHash("#/autopilot/model"))).toBe("autopilot");
  });

  it("round-trips autopilotHref for every tab", () => {
    for (const tab of AUTOPILOT_TABS) expect(parseHash(autopilotHref(tab))).toEqual(autopilot(tab));
  });

  it("lights the menu block of a section and of the autopilot arm, Overview on a system, none on a ship", () => {
    expect(menuSectionOf(section("fleet"))).toBe("fleet");
    expect(menuSectionOf(fleetAt("X1-A-H1"))).toBe("fleet");
    for (const tab of AUTOPILOT_TABS) expect(menuSectionOf(autopilot(tab))).toBe("autopilot");
    expect(menuSectionOf(ship("S-1"))).toBeNull();
    expect(menuSectionOf(system("X1-PZ26"))).toBe("overview");
  });

  it("knows the five menu sections", () => {
    expect(SECTIONS).toHaveLength(5);
  });
});

describe("useRoute", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "#");
  });

  it("follows the hash, in both directions", async () => {
    window.history.replaceState(null, "", "#/overview");
    const { result } = renderHook(() => useRoute());
    expect(result.current).toEqual(section("overview"));

    act(() => { navigate("fleet"); });
    await waitFor(() => { expect(result.current).toEqual(section("fleet")); });

    act(() => { window.location.hash = shipHref("S-1"); });
    await waitFor(() => { expect(result.current).toEqual(ship("S-1")); });

    act(() => { window.history.back(); });
    await waitFor(() => { expect(result.current).toEqual(section("fleet")); });
    act(() => { window.history.forward(); });
    await waitFor(() => { expect(result.current).toEqual(ship("S-1")); });
  });

  it("follows #/contracts, a built section", async () => {
    const { result } = renderHook(() => useRoute());
    act(() => { window.location.hash = "#/contracts"; });
    await waitFor(() => { expect(result.current).toEqual(section("contracts")); });
  });

  it("shows Overview for an unknown hash, and leaves the hash alone", async () => {
    const { result } = renderHook(() => useRoute());
    act(() => { window.location.hash = "#/nowhere-yet"; });
    await waitFor(() => { expect(window.location.hash).toBe("#/nowhere-yet"); });
    expect(result.current).toEqual(section("overview"));
    act(() => { window.location.hash = "#/nowhere"; });
    await waitFor(() => { expect(window.location.hash).toBe("#/nowhere"); });
    expect(result.current).toEqual(section("overview"));
  });

  it("follows an autopilot tab hash, an unknown tab shows Status and the hash stays", async () => {
    const { result } = renderHook(() => useRoute());
    act(() => { window.location.hash = autopilotHref("log"); });
    await waitFor(() => { expect(result.current).toEqual(autopilot("log")); });
    act(() => { window.location.hash = "#/autopilot/nope"; });
    await waitFor(() => { expect(result.current).toEqual(autopilot("status")); });
    expect(window.location.hash).toBe("#/autopilot/nope");
  });

  it("follows a system hash, and replaceRoute can move to one", async () => {
    const { result } = renderHook(() => useRoute());
    act(() => { window.location.hash = systemHref("X1-PZ26"); });
    await waitFor(() => { expect(result.current).toEqual(system("X1-PZ26")); });
    act(() => { replaceRoute(system("X1-AB")); });
    expect(result.current).toEqual(system("X1-AB"));
    expect(window.location.hash).toBe("#/system/X1-AB");
  });

  it("follows a ship hash with a tool, and navigateRoute and replaceRoute set its href", async () => {
    const { result } = renderHook(() => useRoute());
    act(() => { navigateRoute({ kind: "ship", symbol: "S-1", tool: "parts" }); });
    expect(window.location.hash).toBe("#/ship/S-1/parts");
    await waitFor(() => { expect(result.current).toEqual({ kind: "ship", symbol: "S-1", tool: "parts" }); });
    act(() => { replaceRoute(ship("S-2")); });
    expect(result.current).toEqual(ship("S-2"));
    expect(window.location.hash).toBe("#/ship/S-2");
  });

  it("returns the same object until the hash changes", () => {
    window.history.replaceState(null, "", "#/ship/S-1");
    const { result, rerender } = renderHook(() => useRoute());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it("replaceRoute moves the route in place and tells the subscriber", () => {
    window.history.replaceState(null, "", "#/ship/S-1");
    const { result } = renderHook(() => useRoute());
    act(() => { replaceRoute(ship("S-2")); });
    expect(result.current).toEqual(ship("S-2"));
    expect(window.location.hash).toBe("#/ship/S-2");
  });
});

describe("normalizeHash", () => {
  it("replaces an empty hash with #/overview, keeping path and query", () => {
    window.history.replaceState(null, "", "/some/path?__clerk=1");
    const before = window.history.length;
    normalizeHash();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/some/path?__clerk=1#/overview");
    expect(window.history.length).toBe(before);
  });

  it("leaves an existing hash alone", () => {
    window.history.replaceState(null, "", "#/fleet");
    normalizeHash();
    expect(window.location.hash).toBe("#/fleet");
  });
});

describe("goBack and the history stamp", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "#");
  });

  const hashChanged = () => new Promise<void>((resolve) => { window.addEventListener("hashchange", () => { resolve(); }, { once: true }); });
  // A hashchange from this module's own listener runs before this one, so the stamp is set when the promise resolves.
  const go = async (hash: string) => {
    const changed = hashChanged();
    window.location.hash = hash;
    await changed;
  };

  it("a direct link (first entry): Back goes to Fleet, not out of the app", () => {
    window.history.replaceState(null, "", "#/ship/S-1");
    normalizeHash();
    const back = vi.spyOn(window.history, "back");
    const before = window.location.hash;
    goBack();
    expect(back).not.toHaveBeenCalled();
    expect(before).toBe("#/ship/S-1");
    expect(window.location.hash).toBe("#/fleet");
  });

  it("after an in-app step, Back calls history.back; replaces in between add no entry", async () => {
    window.history.replaceState(null, "", "#/overview");
    normalizeHash();
    await go("#/fleet");
    await go(shipHref("A"));
    const length = window.history.length;
    replaceRoute(ship("B"));
    replaceRoute(ship("C"));
    expect(window.history.length).toBe(length);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    goBack();
    expect(back).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe("#/ship/C");
  });

  it("a reload (normalizeHash on a stamped entry) keeps the stamp", async () => {
    window.history.replaceState(null, "", "#/overview");
    normalizeHash();
    await go(shipHref("A"));
    const stamped = window.history.state as unknown;
    normalizeHash();
    expect(window.history.state).toEqual(stamped);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    goBack();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("a foreign key in history.state survives every write", async () => {
    window.history.replaceState({ clerk: 1 }, "", "#/overview");
    normalizeHash();
    expect(window.history.state).toMatchObject({ clerk: 1, "ci:nav": "entry" });
    await go(shipHref("A"));
    replaceRoute(ship("B"));
    // The entry reached by the hash change is new (null state) and got the in-app stamp; replaceRoute kept it.
    expect(window.history.state).toMatchObject({ "ci:nav": "in-app" });
    window.history.replaceState({ clerk: 2 }, "", "#/overview");
    normalizeHash();
    expect(window.history.state).toMatchObject({ clerk: 2, "ci:nav": "entry" });
  });

  it("a state that is not a plain object is left alone", () => {
    window.history.replaceState("opaque", "", "#/overview");
    normalizeHash();
    expect(window.history.state).toBe("opaque");
  });
});

describe("sectionHref", () => {
  it("links to the section's own hash, which parses back to that section", () => {
    expect(sectionHref("fleet")).toBe("#/fleet");
    // `#/autopilot` is the Autopilot route (its Status tab), not a section arm.
    for (const s of SECTIONS.filter((s) => s !== "autopilot")) expect(parseHash(sectionHref(s))).toEqual(section(s));
    expect(parseHash(sectionHref("autopilot"))).toEqual(autopilot("status"));
  });
});

describe("shipHref", () => {
  it("links to the ship's own hash", () => {
    expect(shipHref("AGENT-1")).toBe("#/ship/AGENT-1");
  });

  it("encodes the symbol, so a symbol cannot break out of the route", () => {
    expect(shipHref("A/B #1")).toBe("#/ship/A%2FB%20%231");
  });
});

describe("systemHref", () => {
  it("links to the system's own hash, with the symbol encoded", () => {
    expect(systemHref("X1-PZ26")).toBe("#/system/X1-PZ26");
    expect(systemHref("A/B #1")).toBe("#/system/A%2FB%20%231");
  });
});

describe("BUILT_SECTIONS", () => {
  it("holds Overview, Fleet, Autopilot, Trading and Contracts", () => {
    expect(BUILT_SECTIONS).toEqual(["overview", "fleet", "autopilot", "trading", "contracts"]);
  });
});

describe("a system link that names a ship (meta#405)", () => {
  it("round-trips through parseHash, reserved characters included", () => {
    expect(systemHref("X1-PZ26", "S-1")).toBe("#/system/X1-PZ26/ship/S-1");
    for (const symbol of ["S-1", "A/B #1", "100%"]) {
      expect(parseHash(systemHref("X1/A", symbol))).toEqual({ kind: "system", symbol: "X1/A", ship: symbol });
    }
  });

  it.each(["#/system/X1-A/ship", "#/system/X1-A/ship/", "#/system/X1-A/ship/%E0%A4%A", "#/system/X1-A/S-1", "#/system/X1-A/shipx/S-1"])(
    "%j is the plain system",
    (hash) => {
      expect(parseHash(hash)).toStrictEqual({ kind: "system", symbol: "X1-A" });
    },
  );
});
