import type { Knob } from "../../api/automationService";
import { LOG_IN_REASON } from "../../context/OperatorContext";
import { RESERVE_FLOOR_KNOB } from "../autopilot/knobCatalogue";

/** The slice of a query result the gate reads. Structural, so a `UseQueryResult` fits and a test passes two fields. */
export interface Read<T> {
  status: "pending" | "error" | "success";
  data: T | undefined;
}

export interface BuyGateInput {
  /** The type's price; `undefined` for a type of a yard none of our ships has been to. */
  price: number | undefined;
  agent: Read<{ credits: number }>;
  /** `null` is the knobs route answering 404, which is as unreadable as a failure. */
  knobs: Read<readonly Knob[] | null>;
  /** Why the account may not buy (`gateReason` for `fleet:control`), or `undefined` when it may. */
  controlReason: string | undefined;
  /** Any ship purchase is in flight, at this yard or another. */
  purchasing: boolean;
  /** The last purchase got no clear answer and no copy check has cleared it yet (`usePurchaseHold`). */
  held: boolean;
}

export interface BuyGate {
  buy: { disabled: boolean; label: "Buy" | "Below the cash floor"; title: string | undefined };
  confirm: { disabled: boolean; title: string | undefined };
  /** The agent's credits; `null` until that read answered (`status` `success`). */
  credits: number | null;
  /** `null` until the type has a price and the credits are answered. */
  creditsAfter: number | null;
  floor: number | "Checking…" | "Could not read";
  /** Credits missing to leave the floor untouched; 0 when the rule does not fire or cannot be checked. */
  short: number;
}

/** Why Buy and Confirm are shut after a purchase with no clear answer. Promises no time and no Reconcile press. */
export const HELD_REASON = "The last purchase got no clear answer. Buy comes back after our copy of the game is next reconciled.";

/** How many credits the purchase is short of leaving the floor in hand. A floor of 0 means the rule is off. */
export function floorShortfall({ credits, price, floor }: { credits: number; price: number; floor: number }): number {
  return floor > 0 ? Math.max(0, floor - (credits - price)) : 0;
}

/**
 * Everything the Shipyard tab says about buying one type, from the reads and the operator: the one place the
 * reserve-floor rule and the order of the reasons live. A read counts as answered only when its `status` is `success`:
 * a failed refetch that still holds old data is a failed read, and a disabled read is a pending one. So a
 * read nobody could make never lets a purchase through as if the floor were 0.
 *
 * Buy's title is the first of: signed out (`LOG_IN_REASON`, before even the price), no price, no `fleet:control`, a purchase under way, a purchase with no clear answer (the hold), the floor unread, the credits
 * unread, below the floor. No price comes before the scope on purpose: it is what the waypoint panel always said.
 * Confirm takes the same list without the price, then "Not enough credits" (reachable only with the floor at 0).
 */
export function buyGate({ price, agent, knobs, controlReason, purchasing, held }: BuyGateInput): BuyGate {
  const floorKnob = knobs.status === "success" ? knobs.data?.find((k) => k.name === RESERVE_FLOOR_KNOB) : undefined;
  const floor: BuyGate["floor"] =
    knobs.status === "pending" ? "Checking…" : floorKnob === undefined ? "Could not read" : floorKnob.value;
  const credits = agent.status === "success" ? agent.data?.credits : undefined;

  const creditsAfter = price !== undefined && credits !== undefined ? credits - price : null;
  const short =
    price !== undefined && credits !== undefined && typeof floor === "number"
      ? floorShortfall({ credits, price, floor })
      : 0;

  // What stops a purchase of a priced type, in the order it is told.
  const reason = (): string | undefined => {
    if (controlReason !== undefined) return controlReason;
    if (purchasing) return "A purchase is under way";
    if (held) return HELD_REASON;
    if (floor === "Checking…") return "Checking the reserve floor…";
    if (floor === "Could not read") return "Could not read the reserve floor";
    if (credits === undefined) return agent.status === "pending" ? "Checking your credits…" : "Could not read your credits";
    if (short > 0) return "Below the reserve floor";
    return undefined;
  };

  // Logged out comes first, so every control a visitor sees says the same thing.
  const buyReason =
    controlReason === LOG_IN_REASON ? LOG_IN_REASON : price === undefined ? "Dock a ship here to see price & buy" : reason();
  const confirmReason =
    reason() ?? (credits !== undefined && price !== undefined && credits < price ? "Not enough credits" : undefined);

  return {
    buy: { disabled: buyReason !== undefined, label: short > 0 ? "Below the cash floor" : "Buy", title: buyReason },
    confirm: { disabled: confirmReason !== undefined, title: confirmReason },
    credits: credits ?? null,
    creditsAfter,
    floor,
    short,
  };
}
