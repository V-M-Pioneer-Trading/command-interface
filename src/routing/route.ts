import { useMemo, useSyncExternalStore } from "react";

/** The five menu entries, top to bottom. Hash routes: `#/<section>`; no router library (redesign spec, "Behaviour"). */
export const SECTIONS = ["overview", "fleet", "autopilot", "trading", "contracts"] as const;
export type Section = (typeof SECTIONS)[number];

/** The Autopilot section's tabs, in the order of the strip. */
export const AUTOPILOT_TABS = ["status", "knobs", "log", "routines"] as const;
export type AutopilotTab = (typeof AUTOPILOT_TABS)[number];

/** The ship screen's tools, in the order of the rows. `#/ship/<symbol>/<tool>` opens one; none shows Fly. */
export const SHIP_TOOLS = ["fly", "work", "cargo", "parts"] as const;
export type ShipTool = (typeof SHIP_TOOLS)[number];

/** Hash values of the old tabs that still open a tool: `market` and `cargo` open Cargo, `systems` opens Parts. */
const OLD_TAB = new Map<string, ShipTool>([["market", "cargo"], ["systems", "parts"]]);

/**
 * Where the app is. One arm per kind of place: a menu section, one ship (optionally on one of its tools) or one system's map
 * (neither has a menu entry), the Fleet section filtered to one waypoint (`#/fleet/<waypoint>`, the System map's crowd
 * list links to it; it lights the Fleet block), or the Autopilot section on one of its tabs (it has its own menu entry, `menuSectionOf`).
 * A route with a parameter is a new arm, so the compiler finds every `switch` that must learn it.
 */
export type Route =
  /** `good` is `#/trading/<system>/<good>` (meta#523): Trading opens on that good's prices. */
  | { kind: "section"; section: Section; good?: { system: string; symbol: string } }
  | { kind: "ship"; symbol: string; tool?: ShipTool }
  | { kind: "system"; symbol: string; ship?: string; place?: string }
  | { kind: "fleet"; waypoint: string }
  /** `#/fleet/routes`, or the older `#/routes`: the Routes view of Fleet (meta#494). */
  | { kind: "routes" }
  /** `knobClass` is `#/autopilot/model`: no tab of its own, it opens Knobs on the Model class. */
  | { kind: "autopilot"; tab: AutopilotTab; knobClass?: "model"; routine?: string };

const OVERVIEW: Route = { kind: "section", section: "overview" };

/** A waypoint symbol is `<sector>-<system>-<waypoint>`: at least three non-empty `-` separated parts (`X1-A-H1`). */
const isWaypointSymbol = (symbol: string): boolean => {
  const parts = symbol.split("-");
  return parts.length >= 3 && parts.every((p) => p !== "");
};

/** A symbol param, decoded; "" when it is absent or does not decode. */
const decoded = (param: string | undefined): string => {
  try {
    return decodeURIComponent(param ?? "");
  } catch {
    return "";
  }
};

/**
 * Total: the route named by `#/<section>[/…]`, `#/ship/<symbol>[/…]`, `#/system/<symbol>[/ship/<ship>|/place/<waypoint>]`, `#/fleet/<waypoint>[/…]`, `#/fleet/routes` (or `#/routes`) or
 * `#/autopilot[/<tab>]` (`#/autopilot/routines/<kind>` opens that routine), else Overview (an unknown or empty hash, an empty or undecodable ship, system or waypoint
 * symbol; a fleet waypoint needs at least three non-empty `-` separated parts). An
 * Autopilot hash with no tab or an unknown one shows Status, a ship hash with no tool or an unknown one Fly (the route then has no `tool` key), and neither is rewritten. Splits on `/` before decoding, so
 * an encoded `%2F` stays inside the symbol.
 */
export function parseHash(hash: string): Route {
  if (!hash.startsWith("#/")) return OVERVIEW;
  const [name, param, tabParam, shipParam] = hash.slice(2).split("/");
  if (name === "ship") {
    const symbol = decoded(param);
    const tool = SHIP_TOOLS.find((t) => t === tabParam) ?? (tabParam === undefined ? undefined : OLD_TAB.get(tabParam));
    if (!symbol) return OVERVIEW;
    return tool === undefined ? { kind: "ship", symbol } : { kind: "ship", symbol, tool };
  }
  if (name === "system") {
    const symbol = decoded(param);
    if (!symbol) return OVERVIEW;
    const ship = tabParam === "ship" ? decoded(shipParam) : "";
    const place = tabParam === "place" ? decoded(shipParam) : "";
    if (place) return { kind: "system", symbol, place };
    return ship ? { kind: "system", symbol, ship } : { kind: "system", symbol };
  }
  if (name === "routes" || (name === "fleet" && param === "routes")) return { kind: "routes" };
  if (name === "fleet") {
    const waypoint = decoded(param);
    return isWaypointSymbol(waypoint) ? { kind: "fleet", waypoint } : { kind: "section", section: "fleet" };
  }
  if (name === "autopilot" && param === "model") return { kind: "autopilot", tab: "knobs", knobClass: "model" };
  if (name === "autopilot") {
    const tab = AUTOPILOT_TABS.find((t) => t === param) ?? "status";
    const routine = tab === "routines" ? decoded(tabParam) : "";
    return routine ? { kind: "autopilot", tab, routine } : { kind: "autopilot", tab };
  }
  if (name === "trading") {
    const system = decoded(param);
    const symbol = decoded(tabParam);
    if (system && symbol) return { kind: "section", section: "trading", good: { system, symbol } };
  }
  const section = SECTIONS.find((s) => s === name);
  return section ? { kind: "section", section } : OVERVIEW;
}

/** The menu block a route lights: its section, Overview for a system (one map), or none (a ship has no menu entry). Exhaustive, so a new arm must answer. */
export function menuSectionOf(route: Route): Section | null {
  switch (route.kind) {
    case "section":
      return route.section;
    case "autopilot":
      return "autopilot";
    case "fleet":
    case "routes":
      return "fleet";
    case "system":
      return "overview";
    case "ship":
      return null;
  }
}

/** Sections that exist. Each section ticket adds its id here and its render branch in `SectionCell`; the rest are disabled in the menu. */
export const BUILT_SECTIONS: readonly Section[] = ["overview", "fleet", "autopilot", "trading", "contracts"];

/** The link to one menu section: `#/<section>`. */
export function sectionHref(section: Section): string {
  return `#/${section}`;
}

/** The link to one good's prices in Trading, dropped from the hash once opened. */
export function tradingHref(system: string, good: string): string {
  return `#/trading/${encodeURIComponent(system)}/${encodeURIComponent(good)}`;
}

/** The link to one ship: `#/ship/<symbol>`, or `#/ship/<symbol>/<tool>` for one of its tools. The symbol is encoded, so whoever parses the route must decode it. */
export function shipHref(symbol: string, tool?: ShipTool): string {
  return `#/ship/${encodeURIComponent(symbol)}${tool === undefined ? "" : `/${tool}`}`;
}

/**
 * The link to one system's map: `#/system/<symbol>`, encoded like `shipHref`. With `ship` it is
 * `#/system/<symbol>/ship/<ship>`: the map takes that ship as its first pick and then drops it from the hash (meta#405).
 */
export function systemHref(symbol: string, ship?: string): string {
  return `#/system/${encodeURIComponent(symbol)}${ship === undefined ? "" : `/ship/${encodeURIComponent(ship)}`}`;
}

/** The link to one system's map with a place picked (meta#521), dropped from the hash like a linked ship. */
export function placeHref(symbol: string, waypoint: string): string {
  return `#/system/${encodeURIComponent(symbol)}/place/${encodeURIComponent(waypoint)}`;
}

/** The link to the Fleet section filtered to one waypoint: `#/fleet/<waypoint symbol>`, encoded like `systemHref`. */
export function fleetHref(waypoint: string): string {
  return `#/fleet/${encodeURIComponent(waypoint)}`;
}

/** The link to the Routes view of Fleet. */
export const ROUTES_HREF = "#/fleet/routes";

/** The link to one routine on the Routines tab (meta#629). */
export const routineHref = (kind: string): string => `#/autopilot/routines/${encodeURIComponent(kind)}`;

/** The link to one Autopilot tab: `#/autopilot/<tab>`. A tab click sets it, so it is a history entry. */
export function autopilotHref(tab: AutopilotTab): string {
  return `#/autopilot/${tab}`;
}

function hrefOf(route: Route): string {
  switch (route.kind) {
    case "autopilot":
      if (route.knobClass === "model") return "#/autopilot/model";
      return route.routine === undefined ? autopilotHref(route.tab) : routineHref(route.routine);
    case "ship":
      return shipHref(route.symbol, route.tool);
    case "system":
      return route.place === undefined ? systemHref(route.symbol, route.ship) : placeHref(route.symbol, route.place);
    case "fleet":
      return fleetHref(route.waypoint);
    case "routes":
      return ROUTES_HREF;
    case "section":
      return route.good === undefined ? sectionHref(route.section) : tradingHref(route.good.system, route.good.symbol);
  }
}

// `replaceState` raises no `hashchange`, so a replace tells its subscribers itself.
const replaced = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  replaced.add(onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    replaced.delete(onChange);
  };
}

/** The raw hash string, as the browser has it (a replace re-renders it too). For the one reader that must tell `#/overview` from an unknown hash that also shows Overview. */
export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash, () => "");
}

/**
 * The current route. A section nobody built shows Overview. The snapshot is the raw hash string, so an unknown hash is
 * never rewritten, and the returned object only changes when the hash does (compare its fields in effects).
 */
export function useRoute(): Route {
  const hash = useHash();
  return useMemo(() => {
    const route = parseHash(hash);
    return route.kind === "section" && !BUILT_SECTIONS.includes(route.section) ? OVERVIEW : route;
  }, [hash]);
}

/** Sets the hash, so the browser's back and forward buttons move between sections. */
export function navigate(section: Section): void {
  window.location.hash = `#/${section}`;
}

/** Opens any route by setting the hash, so it is a history entry and Back works (`navigate` is for a menu section). */
export function navigateRoute(route: Route): void {
  window.location.hash = hrefOf(route);
}

/** Changes the route in place: no history entry, so Back still leaves for where the user came from. */
export function replaceRoute(route: Route): void {
  window.history.replaceState(window.history.state, "", hrefOf(route));
  replaced.forEach((onChange) => { onChange(); });
}

// Where an entry came from, kept in `history.state` under one key (Clerk and others keep theirs beside it):
// "entry" = the first page of this tab's session or a reload of it, "in-app" = reached by a hash change inside the app.
const STAMP = "ci:nav";
type Stamp = "entry" | "in-app";

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && Object.getPrototypeOf(v) === Object.prototype;

function stampOf(): Stamp | null {
  const state: unknown = window.history.state;
  const stamp = isPlainObject(state) ? state[STAMP] : undefined;
  return stamp === "entry" || stamp === "in-app" ? stamp : null;
}

/** Marks the current entry unless it has a stamp already (a reload and back/forward keep theirs), or its state is not ours to extend. */
function stampUnstamped(stamp: Stamp): void {
  const state: unknown = window.history.state;
  if (stampOf() !== null || !(state === null || state === undefined || isPlainObject(state))) return;
  window.history.replaceState({ ...state, [STAMP]: stamp }, "");
}

let listening = false;

/**
 * Call once, before render. An empty hash → `#/overview`, replacing the entry (no extra history step; the URL is
 * relative so path and query, Clerk's sign-in params, are kept). The first entry is stamped `entry`, and one
 * `hashchange` listener stamps every later unstamped entry `in-app`, which is what `goBack` reads.
 */
export function normalizeHash(): void {
  if (!window.location.hash) window.history.replaceState(window.history.state, "", "#/overview");
  stampUnstamped("entry");
  if (!listening) {
    listening = true;
    window.addEventListener("hashchange", () => { stampUnstamped("in-app"); });
  }
}

/** Back to where the user came from: the previous entry when it is one of ours, else the Fleet section (a link opened in a new tab). */
export function goBack(): void {
  if (stampOf() === "in-app") window.history.back();
  else navigate("fleet");
}
