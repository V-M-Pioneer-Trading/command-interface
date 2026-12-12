import type { Ship } from "../../api/agentService";
import type { Shipyard } from "../../api/navigationService";
import { count, field, isRecord, records, text } from "../shipyard/yard";

/**
 * The rules of outfitting from the Systems tab, pure: what a Remove or Install control may do, why not, and what it
 * costs. Reads only data the app already holds (the ship, the fleet, a stored yard read); it never asks for more.
 */

export const IN_TRANSIT_REASON = "In transit";
export const NOT_DOCKED_REASON = "Dock at a shipyard first";
export const NO_SHIPYARD_REASON = "No shipyard here";
export const HOLD_FULL_REASON = "Hold full";
export const NO_REQUIREMENTS_NOTE = "Requirements not known here; the game checks on install";

export type PartKind = "module" | "mount";

export interface OutfitContext {
  ship: Ship;
  /** Every ship of ours (the fleet read), where a part's requirements may be known from. */
  fleet: readonly Ship[];
  /** The stored yard read, `undefined` while unanswered or failed. */
  yard: Shipyard | undefined;
  /** Whether the ship's waypoint has the SHIPYARD trait: "unknown" until the waypoint list answers. */
  shipyard: "unknown" | "yes" | "no";
  credits: number | undefined;
  /** The first reason `useShipActions` blocks, or null. */
  blocked: string | null;
}

export interface Control {
  /** A line the control carries besides its reason: requirements unknown, or a rule the game checks. */
  note: string | null;
  enabled: boolean;
  /** Why it is disabled; null when enabled. */
  reason: string | null;
  /** The fee before the click; `undefined` is "fee shown after". */
  fee: number | undefined;
}

export interface HoldPart extends Control {
  symbol: string;
  name: string;
  /** False when the part needs more slots, power or crew than is free: it is listed with its reason, not installable. */
  offered: boolean;
}

/** `slots` counts as 0 for capacity; `slotsStated` says whether the requirements gave it, which a module's fee needs. */
interface Reqs { power: number; crew: number; slots: number; slotsStated: boolean }

const reqsOf = (part: unknown): Reqs | undefined => {
  const r = field(part, "requirements");
  if (!isRecord(r)) return undefined;
  return { power: count(r.power) ?? 0, crew: count(r.crew) ?? 0, slots: count(r.slots) ?? 0, slotsStated: count(r.slots) !== undefined };
};
const sum = (parts: readonly unknown[], pick: (r: Reqs) => number) => parts.reduce<number>((n, p) => n + pick(reqsOf(p) ?? { power: 0, crew: 0, slots: 0, slotsStated: false }), 0);

/** What the ship has free. A missing requirement field counts as 0. */
function freeCapacity(ship: Ship) {
  const modules = records(ship.modules) ?? [];
  const mounts = records(ship.mounts) ?? [];
  const used = [ship.frame, ship.engine, ...modules, ...mounts];
  // shortcut: crew rule inferred, the game's check is undocumented; relax if the game allows more
  const crew = (count(field(ship.crew, "capacity")) ?? 0) - (count(field(ship.crew, "required")) ?? 0);
  return {
    power: (count(field(ship.reactor, "powerOutput")) ?? 0) - sum(used, (r) => r.power),
    crew,
    slots: (count(field(ship.frame, "moduleSlots")) ?? 0) - sum(modules, (r) => r.slots),
  };
}

/** A part's requirements from stored reads only: the same symbol installed on one of our ships, else a yard's ship. */
function findReqs(ctx: OutfitContext, kind: PartKind, symbol: string): Reqs | undefined {
  const key = kind === "module" ? "modules" : "mounts";
  for (const s of [ctx.ship, ...ctx.fleet]) {
    for (const p of records(s[key]) ?? []) if (p.symbol === symbol) { const r = reqsOf(p); if (r) return r; }
  }
  for (const y of records(ctx.yard?.ships) ?? []) {
    for (const p of records(y[key]) ?? []) if (p.symbol === symbol) { const r = reqsOf(p); if (r) return r; }
  }
  return undefined;
}

/** The yard's flat fee, only from a yard read that answered for the ship's own waypoint while it is not under way. */
function yardFee(ctx: OutfitContext): number | undefined {
  const { ship, yard } = ctx;
  if (ship.nav.status === "IN_TRANSIT" || ctx.shipyard !== "yes" || yard === undefined) return undefined;
  if (yard.symbol !== undefined && yard.symbol !== ship.nav.waypointSymbol) return undefined;
  return count(yard.modificationsFee);
}

/** A mount costs the flat fee, a module the fee for each slot it takes (Shipyard.json:39). */
function feeOf(ctx: OutfitContext, kind: PartKind, slots: number | undefined): number | undefined {
  const base = yardFee(ctx);
  if (base === undefined) return undefined;
  if (kind === "mount") return base;
  return slots === undefined ? undefined : base * slots;
}

/** The reasons every control shares, in order: blocked, in transit, then (mounts only) not docked and no shipyard. */
function gateReason(ctx: OutfitContext, kind: PartKind): string | null {
  if (ctx.blocked !== null) return ctx.blocked;
  if (ctx.ship.nav.status === "IN_TRANSIT") return IN_TRANSIT_REASON;
  if (kind === "mount") {
    if (ctx.ship.nav.status !== "DOCKED") return NOT_DOCKED_REASON;
    if (ctx.shipyard === "no") return NO_SHIPYARD_REASON;
  }
  return null;
}

const creditReason = (ctx: OutfitContext, fee: number | undefined): string | null =>
  fee !== undefined && ctx.credits !== undefined && fee > ctx.credits ? `Not enough credits (fee ${String(fee)})` : null;

/** Remove the installed module or mount at `index` of the ship's own list. */
export function removeControl(ctx: OutfitContext, kind: PartKind, index: number): Control {
  const part = (records(kind === "module" ? ctx.ship.modules : ctx.ship.mounts) ?? [])[index];
  const r = reqsOf(part);
  const fee = feeOf(ctx, kind, kind === "module" && r?.slotsStated === true ? r.slots : undefined);
  const symbol = text(part?.symbol) ?? "";
  const reason = gateReason(ctx, kind) ?? holdFullReason(ctx, kind, part) ?? creditReason(ctx, fee);
  const people = kind === "module" && PEOPLE_MODULES.some((p) => symbol.startsWith(p)) ? PEOPLE_NOTE : null;
  return { enabled: reason === null, reason, fee, note: crewNote(ctx, kind, symbol, part) ?? people };
}

const CREW_MODULE = "MODULE_CREW_QUARTERS";
const PEOPLE_MODULES = ["MODULE_ENVOY_QUARTERS", "MODULE_PASSENGER_CABIN"];
export const PEOPLE_NOTE = "The game refuses if anyone is aboard in it";

/** Removing crew quarters should leave room for the crew aboard: a note, never a disable (the game decides). shortcut: crew rule inferred, the game's check is undocumented; relax if the game allows more. */
function crewNote(ctx: OutfitContext, kind: PartKind, symbol: string, part: Record<string, unknown> | undefined): string | null {
  if (kind !== "module" || !symbol.startsWith(CREW_MODULE)) return null;
  const left = (count(field(ctx.ship.crew, "capacity")) ?? 0) - (count(part?.capacity) ?? 0);
  const aboard = Math.max(count(field(ctx.ship.crew, "current")) ?? 0, count(field(ctx.ship.crew, "required")) ?? 0);
  return left >= aboard ? null : `Crew may not fit: room for ${String(left)} without it, ${String(aboard)} aboard; the game checks`;
}

function holdFullReason(ctx: OutfitContext, kind: PartKind, part: Record<string, unknown> | undefined): string | null {
  const { units, capacity } = ctx.ship.cargo;
  const lost = kind === "module" && text(part?.symbol)?.startsWith("MODULE_CARGO_HOLD") === true ? (count(part?.capacity) ?? 0) : 0;
  return units + 1 <= capacity - lost ? null : HOLD_FULL_REASON;
}

function fitReason(ctx: OutfitContext, kind: PartKind, r: Reqs): string | null {
  const free = freeCapacity(ctx.ship);
  const short = [
    kind === "module" && r.slots > free.slots ? `${String(r.slots)} slots, ${String(free.slots)} free` : null,
    r.power > free.power ? `${String(r.power)} power, ${String(free.power)} free` : null,
    r.crew > free.crew ? `${String(r.crew)} crew, ${String(free.crew)} free` : null,
  ].filter((s) => s !== null);
  return short.length === 0 ? null : `Needs ${short.join("; ")}`;
}

/** The parts of the hold that go into a free cell (`module`) or a free mounting point (`mount`). */
export function holdParts(ctx: OutfitContext, kind: PartKind): HoldPart[] {
  const prefix = kind === "module" ? "MODULE_" : "MOUNT_";
  return (records(ctx.ship.cargo.inventory) ?? []).flatMap((item): HoldPart[] => {
    const symbol = text(item.symbol);
    if (symbol === undefined || !symbol.startsWith(prefix) || (count(item.units) ?? 0) < 1) return [];
    const r = findReqs(ctx, kind, symbol);
    const fit = r === undefined ? null : fitReason(ctx, kind, r);
    const fee = feeOf(ctx, kind, r?.slotsStated === true ? r.slots : undefined);
    const reason = gateReason(ctx, kind) ?? fit ?? creditReason(ctx, fee);
    return [{ symbol, name: text(item.name) ?? symbol, offered: fit === null, enabled: reason === null, reason, fee, note: r === undefined ? NO_REQUIREMENTS_NOTE : null }];
  });
}
