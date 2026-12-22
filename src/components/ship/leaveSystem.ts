import type { Ship } from "../../api/agentService";
import type { GateRefreshResponse, KnownSystem } from "../../api/navigationService";
import { UNDER_WAY } from "../common/statusWords";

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

export type LeaveWay = "jump" | "warp";

/** The go button of the bar for a picked system. `disabled` is the reason, or null when it can be pressed. */
type LeaveGo =
  | { kind: "gate"; gate: string | null; disabled: string | null }
  | { kind: "jump"; gate: string | null; disabled: string | null }
  | { kind: "warp"; disabled: string | null }
  | { kind: "none"; reason: string };

interface LeaveOffer {
  /** Each way's reason it cannot reach the picked system in principle, or null when it can. */
  options: Record<LeaveWay, string | null>;
  /** The way the chooser shows: the asked-for one if it reaches, else Jump, else Warp, else none. */
  way: LeaveWay | null;
  go: LeaveGo;
}

const NOT_CONNECTED = "Not connected to this system by a gate";
const NO_WARP_DRIVE = "No warp drive fitted";
const NOT_CHARTED_SYSTEM = "Not charted";
const GATE_NOT_READ = "Gate not read yet";
const CHOOSE_WAYPOINT = "Choose a waypoint";
const NO_GATE_IN_LIST = "No gate in this system's waypoints";
const OWN_SYSTEM = "This is the ship's own system";

/**
 * What the bar says about a picked system `target` (meta#399): which ways can reach it, the way shown, and the one go button.
 * Pure: the caller owns every read (`systems` the known-systems list, `waypoints` the ship's own system's list, `arrive` the
 * warp's chosen waypoint) and presses nothing here. Jump at a gate sends the far gate stored for `target`; a Jump from
 * anywhere else is "Fly to the gate", which sends nothing and names the gate of the SHIP's system as the waypoint list says
 * (`KnownSystem.gate` is not the ship's position). First match wins, as in `leaveReason`.
 */
export function leaveOffer(
  target: string,
  { ship, systems, waypoints, blocked, cooling, arrive, way }: {
    ship: Ship;
    systems: readonly SystemRow[] | undefined;
    waypoints: readonly { symbol: string; type: string }[] | undefined;
    blocked: string | null;
    cooling: boolean;
    arrive: string | null;
    way: LeaveWay | null;
  },
): LeaveOffer {
  if (target === ship.nav.systemSymbol) return { options: { jump: OWN_SYSTEM, warp: OWN_SYSTEM }, way: null, go: { kind: "none", reason: OWN_SYSTEM } };
  const jumpTarget = jumpTargets(ship, systems).find((t) => t.system === target);
  const options: Record<LeaveWay, string | null> = {
    jump:
      systems === undefined ? SYSTEMS_NOT_LOADED
        : jumpTargets(ship, systems).length === 0 ? NO_CONNECTIONS_KNOWN // the own gate was not read (meta#351): not "not connected"
          : jumpTarget === undefined ? NOT_CONNECTED : null,
    warp: !warpDrawn(ship) ? NO_WARP_DRIVE : warpTargets(ship, systems).some((t) => t.system === target) ? null : NOT_CHARTED_SYSTEM,
  };
  const chosen: LeaveWay | null =
    way !== null && options[way] === null ? way : options.jump === null ? "jump" : options.warp === null ? "warp" : null;
  if (chosen === null) return { options, way: null, go: { kind: "none", reason: `${options.jump ?? ""}; ${(options.warp ?? "").toLowerCase()}` } };

  if (chosen === "warp") {
    const reason = leaveReason("warp", { ship, blocked, cooling, systems });
    return { options, way: chosen, go: { kind: "warp", disabled: reason ?? (arrive === null ? CHOOSE_WAYPOINT : null) } };
  }
  if (!jumpDrawn(ship)) {
    const gate = waypoints?.find((w) => w.type === "JUMP_GATE")?.symbol ?? null;
    const disabled = ship.nav.status === "IN_TRANSIT" ? UNDER_WAY : gate === null ? NO_GATE_IN_LIST : null;
    return { options, way: chosen, go: { kind: "gate", gate, disabled } };
  }
  const gate = jumpTarget?.gate ?? null;
  return { options, way: chosen, go: { kind: "jump", gate, disabled: leaveReason("jump", { ship, blocked, cooling, systems }) ?? (gate === null ? GATE_NOT_READ : null) } };
}
