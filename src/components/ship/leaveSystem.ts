import type { Ship } from "../../api/agentService";
import type { GateRefreshResponse, KnownSystem } from "../../api/navigationService";

/** The slice of a known system the rules read. */
type SystemRow = Pick<KnownSystem, "symbol" | "charted" | "connections" | "gate" | "x" | "y">;

export interface JumpTarget {
  system: string;
  /** The far system's gate waypoint (what the jump takes), or null: its symbol is not stored, so it is listed but cannot be chosen. */
  gate: string | null;
}

export interface WarpTarget {
  system: string;
  /** Galaxy units from the ship's system, or null when either end has no coordinates yet. */
  distance: number | null;
}

const WARP_DRIVE = "MODULE_WARP_DRIVE_";
const NOT_IN_ORBIT = "Not in orbit";
export const COOLING_REASON = "Cooling down";
/** The Jump dialog's copy for an empty connection list (it no longer disables Jump…: the dialog offers the re-read, meta#351). */
export const NO_CONNECTIONS_KNOWN = "No connections known: this system's gate was not read yet (uncharted or under construction when first walked)";
export const NO_WARP_TARGETS = "No charted system to warp to";
export const SYSTEMS_NOT_LOADED = "Known systems not loaded yet";

/** Jump applies in principle when the ship's current waypoint is a jump gate (the ships copy, not a waypoint read: that one loads async). */
export const jumpDrawn = (ship: Ship): boolean => ship.nav.route.destination.type === "JUMP_GATE";

/** Warp applies in principle when a warp drive module is fitted. */
export const warpDrawn = (ship: Ship): boolean => (ship.modules ?? []).some((m) => m.symbol.startsWith(WARP_DRIVE));

/** The warp drive's stored `range`, a hint only (the game decides what a warp costs). */
export const warpRange = (ship: Ship): number | null => {
  const drive = (ship.modules ?? []).find((m) => m.symbol.startsWith(WARP_DRIVE));
  return drive?.range ?? null;
};

/** Connections of the system the ship is in; each far system with its gate (`gate ?? null`). Empty while `systems` is unread. */
export function jumpTargets(ship: Ship, systems: readonly SystemRow[] | undefined): JumpTarget[] {
  const own = systems?.find((s) => s.symbol === ship.nav.systemSymbol);
  const bySymbol = new Map((systems ?? []).map((s) => [s.symbol, s]));
  return (own?.connections ?? []).map((system) => ({ system, gate: bySymbol.get(system)?.gate ?? null }));
}

/** Charted systems except the ship's own, nearest first; one with no coordinates yet (or the ship's own system with none) has no distance and comes last, in symbol order. */
export function warpTargets(ship: Ship, systems: readonly SystemRow[] | undefined): WarpTarget[] {
  const own = systems?.find((s) => s.symbol === ship.nav.systemSymbol);
  const ox = own?.x ?? null;
  const oy = own?.y ?? null;
  return (systems ?? [])
    .filter((s) => s.charted && s.symbol !== ship.nav.systemSymbol)
    .map((s) => ({
      system: s.symbol,
      distance: ox === null || oy === null || s.x == null || s.y == null ? null : Math.round(Math.hypot(s.x - ox, s.y - oy)),
    }))
    .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity) || a.system.localeCompare(b.system, "en", { numeric: true }));
}

/** "Re-read gate" is offered when the list is empty or any target has no stored gate: the cases a re-read can change. */
export const rereadShown = (targets: readonly JumpTarget[]): boolean => targets.length === 0 || targets.some((t) => t.gate === null);

/** What a re-read found, in words: each outcome has its own sentence, none is a generic error. */
export function rereadWords({ outcome }: Pick<GateRefreshResponse, "outcome" | "gate">): string {
  switch (outcome) {
    case "READ":
      return "Gate read: the connections are up to date";
    case "UNCHARTED":
      return "Gate still uncharted";
    case "UNDER_CONSTRUCTION":
      return "Gate still under construction";
    case "NO_GATE":
      return "No known gate for this system. The system's first walk did not store one: reload the page to run it again";
    case "UNREADABLE":
      return "The game says this gate cannot be read";
  }
}

/**
 * Why a drawn Jump / Warp button is disabled, or null. First match wins: the action gate (`blocked`: scope, autopilot,
 * busy), not in orbit, jump only cooling down (the reactor cooldown is shared with extract and survey; warp has none),
 * then an empty list (warp only: an empty Jump list still opens the dialog, which offers the gate re-read).
 */
export function leaveReason(
  kind: "jump" | "warp",
  { ship, blocked, cooling, systems }: { ship: Ship; blocked: string | null; cooling: boolean; systems: readonly SystemRow[] | undefined },
): string | null {
  if (blocked !== null) return blocked;
  if (ship.nav.status !== "IN_ORBIT") return NOT_IN_ORBIT;
  if (kind === "jump" && cooling) return COOLING_REASON;
  if (systems === undefined) return SYSTEMS_NOT_LOADED;
  if (kind === "jump") return null;
  return warpTargets(ship, systems).length === 0 ? NO_WARP_TARGETS : null;
}
