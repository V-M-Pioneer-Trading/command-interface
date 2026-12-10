import { useSyncExternalStore } from "react";

/** The seven menu entries, top to bottom. Hash routes: `#/<section>`; no router library (redesign spec, "Behaviour"). */
export const SECTIONS = ["overview", "galaxy", "fleet", "autopilot", "routes", "trading", "contracts"] as const;
export type Section = (typeof SECTIONS)[number];

/** Total: the section named by `#/<section>[/…]`, else Overview (an unknown or empty hash shows Overview). */
export function parseHash(hash: string): Section {
  const name = /^#\/([a-z]+)(?:\/|$)/.exec(hash)?.[1];
  return SECTIONS.find((s) => s === name) ?? "overview";
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => { window.removeEventListener("hashchange", onChange); };
}

/** The current section. The snapshot is the raw hash string, so an unknown hash is never rewritten. */
export function useRoute(): Section {
  return parseHash(useSyncExternalStore(subscribe, () => window.location.hash, () => ""));
}

/** Sets the hash, so the browser's back and forward buttons move between sections. */
export function navigate(section: Section): void {
  window.location.hash = `#/${section}`;
}

/**
 * Empty hash on load → `#/overview`, replacing the entry (no extra history step). The URL is relative so path and
 * query (Clerk's sign-in params) are kept. Call once, before render.
 */
export function normalizeHash(): void {
  if (!window.location.hash) window.history.replaceState(window.history.state, "", "#/overview");
}

/** Sections that exist. Each section ticket adds its id here and its render branch in `SectionCell`; the rest are disabled in the menu. */
export const BUILT_SECTIONS: readonly Section[] = ["overview", "fleet"];

/** The link to one ship: `#/ship/<symbol>`. The symbol is encoded, so whoever parses the route must decode it. */
export function shipHref(symbol: string): string {
  return `#/ship/${encodeURIComponent(symbol)}`;
}
