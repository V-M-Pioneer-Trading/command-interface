import { useMemo, useSyncExternalStore } from "react";

/** The seven menu entries, top to bottom. Hash routes: `#/<section>`; no router library (redesign spec, "Behaviour"). */
export const SECTIONS = ["overview", "galaxy", "fleet", "autopilot", "routes", "trading", "contracts"] as const;
export type Section = (typeof SECTIONS)[number];

/**
 * Where the app is. One arm per kind of place: a menu section, one ship, or one system's map (no menu entry). A route
 * with a parameter is a new arm, so the compiler finds every `switch` that must learn it.
 */
export type Route =
  | { kind: "section"; section: Section }
  | { kind: "ship"; symbol: string }
  | { kind: "system"; symbol: string };

const OVERVIEW: Route = { kind: "section", section: "overview" };

/**
 * Total: the route named by `#/<section>[/…]`, `#/ship/<symbol>[/…]` or `#/system/<symbol>[/…]`, else Overview (an
 * unknown or empty hash, an empty or undecodable ship or system symbol). Splits on `/` before decoding, so an encoded
 * `%2F` stays inside the symbol.
 */
export function parseHash(hash: string): Route {
  if (!hash.startsWith("#/")) return OVERVIEW;
  const [name, param] = hash.slice(2).split("/");
  if (name === "ship" || name === "system") {
    try {
      const symbol = decodeURIComponent(param ?? "");
      return symbol ? { kind: name, symbol } : OVERVIEW;
    } catch {
      return OVERVIEW;
    }
  }
  const section = SECTIONS.find((s) => s === name);
  return section ? { kind: "section", section } : OVERVIEW;
}

/** Sections that exist. Each section ticket adds its id here and its render branch in `SectionCell`; the rest are disabled in the menu. */
export const BUILT_SECTIONS: readonly Section[] = ["overview", "fleet"];

/** The link to one ship: `#/ship/<symbol>`. The symbol is encoded, so whoever parses the route must decode it. */
export function shipHref(symbol: string): string {
  return `#/ship/${encodeURIComponent(symbol)}`;
}

/** The link to one system's map: `#/system/<symbol>`, encoded like `shipHref`. */
export function systemHref(symbol: string): string {
  return `#/system/${encodeURIComponent(symbol)}`;
}

function hrefOf(route: Route): string {
  switch (route.kind) {
    case "ship":
      return shipHref(route.symbol);
    case "system":
      return systemHref(route.symbol);
    case "section":
      return `#/${route.section}`;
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

/**
 * The current route. A section nobody built shows Overview. The snapshot is the raw hash string, so an unknown hash is
 * never rewritten, and the returned object only changes when the hash does (compare its fields in effects).
 */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");
  return useMemo(() => {
    const route = parseHash(hash);
    return route.kind === "section" && !BUILT_SECTIONS.includes(route.section) ? OVERVIEW : route;
  }, [hash]);
}

/** Sets the hash, so the browser's back and forward buttons move between sections. */
export function navigate(section: Section): void {
  window.location.hash = `#/${section}`;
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
