import type { Shipyard } from "../../api/navigationService";
import { frameOfType, shipSpriteId } from "../../map/sprites/ships";
import { typeWords } from "../system/typeCopy";

/** Under the types of a yard no ship of ours has been to: why there are no prices. */
export const UNPRICED_NOTE =
  "A yard lists its types to anyone. Prices and the full fit are only known once one of your ships has been there.";

/** What the screen says for a field the yard did not give. */
const NONE = "—";

/** A part of a type's fit, as the card lists it. */
export interface YardPart {
  symbol: string | undefined;
  words: string;
}

/** One ship type of a yard, every field already worded for the screen. */
export interface YardShip {
  type: string;
  name: string;
  /** "" when the yard gave none. */
  description: string;
  spriteId: string;
  supply: string;
  /** `undefined` for a type none of our ships has seen priced. */
  price: number | undefined;
  frame: string;
  reactor: string;
  engine: string;
  modules: string;
  mounts: string;
  /** The parts behind those four words; an empty list leaves the words alone ("—" or "None"). */
  fit: { reactor: YardPart[]; engine: YardPart[]; modules: YardPart[]; mounts: YardPart[] };
  /** "<cargo> · <fuel> · <crew>". */
  capacity: string;
}

export interface YardRead {
  ships: YardShip[];
  /** At least one type has no price: a yard no ship of ours has been to, or one that lists more than it priced. */
  unpriced: boolean;
}

// A yard ship is an open-ended object (`additionalProperties`): the fit fields are whatever SpaceTraders sent. This
// file is the one place that narrows it, by tolerant guards, so a missing or odd field is "—" and never a throw.
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const text = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
export const count = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
export const records = (v: unknown): Record<string, unknown>[] | undefined => (Array.isArray(v) ? v.filter(isRecord) : undefined);
export const field = (v: unknown, key: string): unknown => (isRecord(v) ? v[key] : undefined);

/** "Light Freighter · 3 module slots · 1 mounts": the parts the yard gave, "—" when it gave none. */
function frameWords(frame: unknown): string {
  const slots = count(field(frame, "moduleSlots"));
  const points = count(field(frame, "mountingPoints"));
  const parts = [
    text(field(frame, "name")),
    slots === undefined ? undefined : `${String(slots)} module slots`,
    points === undefined ? undefined : `${String(points)} mounts`,
  ].filter((p) => p !== undefined);
  return parts.length === 0 ? NONE : parts.join(" · ");
}

function engineWords(engine: unknown): string {
  const speed = count(field(engine, "speed"));
  const parts = [text(field(engine, "name")), speed === undefined ? undefined : `speed ${String(speed)}`].filter((p) => p !== undefined);
  return parts.length === 0 ? NONE : parts.join(" · ");
}

/** The names of the entries that have one; "—" when the list is absent, "None" when it is there and names nothing. */
function namesOf(list: unknown): string {
  const entries = records(list);
  if (entries === undefined) return NONE;
  const names = entries.map((e) => text(e.name)).filter((n) => n !== undefined);
  return names.length === 0 ? "None" : names.join(", ");
}

const partOfYard = (part: unknown, words: string | undefined): YardPart[] =>
  words === undefined ? [] : [{ symbol: text(field(part, "symbol")), words }];

const partsOf = (list: unknown): YardPart[] => (records(list) ?? []).flatMap((e) => partOfYard(e, text(e.name)));

/** "<cargo> · <fuel> · <crew>": cargo is the sum of the cargo holds among the modules, fuel the frame's tank, crew its capacity. */
function capacityWords(ship: Record<string, unknown>): string {
  const modules = records(ship.modules);
  const cargo = modules?.reduce(
    (sum, m) => (text(m.symbol)?.startsWith("MODULE_CARGO_HOLD") === true ? sum + (count(m.capacity) ?? 0) : sum),
    0,
  );
  const fuel = count(field(ship.frame, "fuelCapacity"));
  const crew = count(field(ship.crew, "capacity"));
  return [cargo, fuel, crew].map((n) => (n === undefined ? NONE : String(n))).join(" · ");
}

/** `SHIP_LIGHT_HAULER` → "Light hauler". */
const typeName = (type: string): string => typeWords(type.replace(/^SHIP_/, ""));

/**
 * The ship types a yard sells, in the yard's own `shipTypes` order, each joined to its priced entry when there is one.
 * A yard lists its types to anyone; the price and the fit only come once one of our ships has been there, so a type
 * with no entry keeps its words from the type and "—" for the rest.
 */
export function readYard(shipyard: Shipyard): YardRead {
  const types = records(shipyard.shipTypes) ?? [];
  const entries = records(shipyard.ships) ?? [];
  const ships = types.flatMap((t): YardShip[] => {
    const type = text(t.type);
    if (type === undefined) return [];
    const entry = entries.find((e) => e.type === type);
    const frame = entry?.frame;
    return [
      {
        type,
        name: text(entry?.name) ?? typeName(type),
        description: text(entry?.description) ?? "",
        spriteId: shipSpriteId(text(field(frame, "symbol")) ?? frameOfType(type)),
        supply: text(entry?.supply) ?? NONE,
        price: count(entry?.purchasePrice),
        frame: frameWords(frame),
        reactor: text(field(entry?.reactor, "name")) ?? NONE,
        engine: engineWords(entry?.engine),
        modules: namesOf(entry?.modules),
        mounts: namesOf(entry?.mounts),
        fit: {
          reactor: partOfYard(entry?.reactor, text(field(entry?.reactor, "name"))),
          engine: partOfYard(entry?.engine, text(field(entry?.engine, "name")) === undefined ? undefined : engineWords(entry?.engine)),
          modules: partsOf(entry?.modules),
          mounts: partsOf(entry?.mounts),
        },
        capacity: capacityWords(entry ?? {}),
      },
    ];
  });
  return { ships, unpriced: ships.some((s) => s.price === undefined) };
}
