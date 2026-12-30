import type { Contract, Ship } from "../../api/agentService";
import type { Market } from "../../api/navigationService";

/** The rules of the Cargo tool's ticket: what a picked good can do in this ship's state, and how many units each action takes. Pure; the tool only draws it. */
export type CargoAction = "buy" | "sell" | "deliver" | "supply" | "transfer" | "jettison";
export type TradeGood = NonNullable<Market["tradeGoods"]>[number];

/** The order the actions are offered in, and the order the preselected one is looked for in (Jettison last: it is never the default while another action is open). */
const ORDER: readonly CargoAction[] = ["sell", "buy", "deliver", "supply", "transfer", "jettison"];

/** Why Sell waits for the waypoint list: still loading says so, a failed read says it failed (never "not traded here"). */
function unansweredReason(hasMarketplace: boolean | "pending" | "failed"): string | undefined {
  if (hasMarketplace === "pending") return "Checking whether this waypoint has a market";
  if (hasMarketplace === "failed") return "Could not check whether this waypoint has a market";
  return undefined;
}

export interface Offer {
  action: CargoAction;
  /** Why the action cannot be chosen now (it renders disabled); `blocked` leads. */
  reason: string | undefined;
}

export interface Offers {
  aboard: number;
  /** Docked at a waypoint the answered list says has a marketplace. */
  atMarket: boolean;
  /** The market's line for the good; undefined when it is not traded or the market has not answered. */
  tradeGood: TradeGood | undefined;
  /** The market answered with a price list that lacks the good: only then is it "not traded here". */
  notTradedHere: boolean;
  deliverable: Contract[];
  offers: Offer[];
  /** The action that applies first, or null when nothing but Jettison is offered. */
  preselected: CargoAction | null;
}

export interface OffersInput {
  good: string;
  ship: Ship;
  hasMarketplace: boolean | "pending" | "failed";
  /** The market read's answer; undefined until it has answered (or when the ship is not at a market). */
  market: Market | undefined;
  /** `contractGroups(...).running` at the shared clock. */
  running: readonly Contract[];
  otherShips: readonly Ship[];
  /** Units of the good the construction site at the ship's waypoint still needs; 0 when there is none or it is not known. */
  needed?: number;
  blocked: string | null;
}

export function offersFor({ good, ship, hasMarketplace, market, running, otherShips, needed = 0, blocked }: OffersInput): Offers {
  const aboard = (ship.cargo.inventory ?? []).find((i) => i.symbol === good)?.units ?? 0;
  const docked = ship.nav.status === "DOCKED";
  const inTransit = ship.nav.status === "IN_TRANSIT";
  const atMarket = docked && hasMarketplace === true;
  const priced = atMarket && market?.tradeGoods !== undefined;
  const tradeGood = priced ? market.tradeGoods?.find((g) => g.symbol === good) : undefined;
  const notTradedHere = priced && tradeGood === undefined;
  const deliverable = running.filter((c) =>
    (c.terms.deliver ?? []).some(
      (d) => d.tradeSymbol === good && d.destinationSymbol === ship.nav.waypointSymbol && d.unitsFulfilled < d.unitsRequired,
    ),
  );

  const offers: Offer[] = [];
  for (const action of ORDER) {
    // The Ship section's rule: a control that cannot apply in the ship's state is not offered; one that is only forbidden renders disabled with a reason.
    switch (action) {
      case "sell":
        if (aboard > 0 && docked && !notTradedHere && (hasMarketplace === true || typeof hasMarketplace === "string")) {
          offers.push({ action, reason: blocked ?? unansweredReason(hasMarketplace) });
        }
        break;
      case "buy":
        if (atMarket && tradeGood !== undefined) offers.push({ action, reason: blocked ?? undefined });
        break;
      case "deliver":
        if (aboard > 0 && docked) {
          offers.push({ action, reason: blocked ?? (deliverable.length === 0 ? "No contract needs this cargo delivered here" : undefined) });
        }
        break;
      case "supply":
        if (aboard > 0 && !inTransit && needed > 0) offers.push({ action, reason: blocked ?? undefined });
        break;
      case "transfer":
        if (aboard > 0 && !inTransit) {
          offers.push({ action, reason: blocked ?? (otherShips.length === 0 ? "No other ship at this waypoint" : undefined) });
        }
        break;
      case "jettison":
        if (aboard > 0) offers.push({ action, reason: blocked ?? undefined });
        break;
    }
  }
  // Jettison is never preselected: a pick alone must not arm a whole-stack jettison, whatever else is disabled.
  const candidates = offers.filter((o) => o.action !== "jettison");
  const preselected = (candidates.find((o) => o.reason === undefined) ?? candidates[0])?.action ?? null;
  return { aboard, atMarket, tradeGood, notTradedHere, deliverable, offers, preselected };
}

export interface QuoteInput {
  action: CargoAction;
  /** The number the button names (typed or stepped); the quote never rewrites it. */
  amount: number;
  ship: Ship;
  tradeGood: TradeGood | undefined;
  /** Unknown (the agent read has not answered) sets no bound. */
  credits: number | undefined;
  aboard: number;
  blocked: string | null;
  contractPicked: boolean;
  shipPicked: boolean;
  /** As `OffersInput.needed`. */
  needed?: number;
}

export interface Quote {
  /** The most units the action may take now. */
  max: number;
  /** Credits each, when the market states them. */
  price: number | undefined;
  total: number | undefined;
  creditsAfter: number | undefined;
  holdAfter: number;
  /** Why the one button cannot be pressed; undefined when it can. */
  reason: string | undefined;
}

export function quoteFor({ action, amount, ship, tradeGood, credits, aboard, blocked, contractPicked, shipPicked, needed = 0 }: QuoteInput): Quote {
  const free = ship.cargo.capacity - ship.cargo.units;
  // `tradeVolume` is the game's per-trade limit; missing, it sets no bound.
  const perTrade = tradeGood?.tradeVolume;
  const price = action === "buy" ? tradeGood?.purchasePrice : action === "sell" ? tradeGood?.sellPrice : undefined;
  const total = price === undefined ? undefined : price * amount;
  const bound = (n: number) => (perTrade === undefined ? n : Math.min(n, perTrade));
  const affordable = action === "buy" && credits !== undefined && price !== undefined && price > 0 ? Math.floor(credits / price) : Infinity;
  const max = Math.max(0, action === "buy" ? bound(Math.min(free, affordable)) : action === "sell" ? bound(aboard) : action === "supply" ? Math.min(aboard, needed) : aboard);

  let reason: string | undefined;
  if (blocked !== null) reason = blocked;
  else if (!Number.isInteger(amount) || amount < 1) reason = amount >= 1 ? "Enter a whole number of units" : "Enter at least 1 unit";
  else if (action === "buy") {
    if (total !== undefined && credits !== undefined && total > credits) reason = "Not enough credits";
    else if (amount > free) reason = `Only ${String(Math.max(0, free))} free in the hold`;
    else if (perTrade !== undefined && amount > perTrade) reason = `At most ${String(perTrade)} per trade`;
  } else {
    if (amount > aboard) reason = `Only ${String(aboard)} in the hold`;
    else if (action === "sell" && perTrade !== undefined && amount > perTrade) reason = `At most ${String(perTrade)} per trade`;
    else if (action === "supply" && amount > needed) reason = `Only ${String(needed)} still needed`;
  }
  if (reason === undefined && action === "deliver" && !contractPicked) reason = "Select a contract";
  if (reason === undefined && action === "transfer" && !shipPicked) reason = "Select a ship";

  const creditsAfter =
    total === undefined || credits === undefined ? undefined : action === "buy" ? credits - total : action === "sell" ? credits + total : undefined;
  const holdAfter = ship.cargo.units + (action === "buy" ? amount : -amount);
  return { max, price, total, creditsAfter, holdAfter, reason };
}
