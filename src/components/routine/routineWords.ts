import type { Ship } from "../../api/agentService";
import type { ShipTask } from "../../api/automationService";
import { shortSymbol } from "../../utils/spaceTraders";
import type { RoutineStep } from "./readRoutine";

/** The interface's own words for a routine (meta#629, meta#630). A name it does not know is shown as it is. */
const ACTIONS: ReadonlyMap<string, { full: string; short: string }> = new Map([
  ["goTo", { full: "Fly to", short: "Fly" }],
  ["survey", { full: "Survey", short: "Survey" }],
  ["extract", { full: "Extract", short: "Extract" }],
  ["sellHold", { full: "Sell the hold", short: "Sell" }],
  ["sellOthers", { full: "Sell the other goods", short: "Sell others" }],
  ["buyOwed", { full: "Buy what is owed", short: "Buy" }],
  ["deliver", { full: "Deliver", short: "Deliver" }],
  ["fulfil", { full: "Fulfil the contract", short: "Fulfil" }],
  ["readMarket", { full: "Read the market", short: "Read" }],
  ["siphon", { full: "Siphon", short: "Siphon" }],
  ["buyMaterial", { full: "Buy the material", short: "Buy" }],
  ["supplySite", { full: "Supply the site", short: "Supply" }],
]);

const PLACES: ReadonlyMap<string, string> = new Map([
  ["assignedField", "the field"],
  ["assignedMarket", "the market"],
  ["bestMarket", "the best market"],
  ["contractBuyer", "a market for the other goods"],
  ["contractMarket", "the market"],
  ["contractDestination", "the delivery point"],
  ["constructionSeller", "the seller"],
  ["constructionSite", "the site"],
]);

/** The places of a routine with no ship's task to fill them in (the Routines tab, meta#630). */
const ROUTINE_PLACES: ReadonlyMap<string, string> = new Map([
  ["assignedField", "the assigned field"],
  ["assignedMarket", "the assigned market"],
  ["bestMarket", "the best market"],
  ["contractBuyer", "a market for the other goods"],
  ["contractMarket", "the contract's market"],
  ["contractDestination", "the contract's destination"],
  ["constructionSeller", "the material's seller"],
  ["constructionSite", "the construction site"],
]);

/** One sentence per routine the interface knows; another shows its name and none. */
const SENTENCES: ReadonlyMap<string, string> = new Map([
  ["mining", "Survey and extract until the hold is full, then sell until it is empty."],
  ["contract", "Sell what else is aboard, then buy what is owed and deliver it until everything is delivered, then fulfil."],
  ["scout", "Fly to the assigned market and read it."],
  ["siphon", "Siphon until the hold is full, then sell until it is empty."],
  ["construction", "Buy one material at its seller, fly it to the construction site and supply it."],
]);

/** What an action does by itself: none of it is a step of its own. */
const BY_ITSELF: ReadonlyMap<string, string> = new Map([
  ["goTo", "Leaves the dock, flies and waits for the arrival by itself."],
  ["survey", "Goes to orbit and waits out the cooldown by itself."],
  ["extract", "Goes to orbit and waits out the cooldown by itself. One extraction per cooldown."],
  ["sellHold", "Docks, tops the tank up and sells in lots of the market's trade volume."],
  ["sellOthers", "Docks and sells the goods the contract does not ask for."],
  ["buyOwed", "Docks, tops the tank up and buys as much of the owed good as the hold, the trade volume and the cash floor allow."],
  ["deliver", "Docks and delivers what is aboard for the contract."],
  ["fulfil", "One call: the contract pays out."],
  ["readMarket", "Docks, tops the tank up and reads the prices."],
  ["siphon", "Goes to orbit, waits out the cooldown and siphons until the hold is full."],
  ["buyMaterial", "Docks, tops the tank up and buys a full batch of the site's material, if the money above the reserve pays it."],
  ["supplySite", "Docks and supplies what is aboard, never more than the site is known to need."],
]);

export const routineSentence = (kind: string): string | undefined => SENTENCES.get(kind);

export const byItselfWords = (action: string): string | undefined => BY_ITSELF.get(action);

export const placeWords = (place: string): string => ROUTINE_PLACES.get(place) ?? place;

export const actionWords = (action: string): string => ACTIONS.get(action)?.full ?? action;

/** A step of a routine with no ship: "Fly to the assigned field". */
export function routineStepWords({ action, place }: RoutineStep): string {
  const known = ACTIONS.get(action)?.full;
  const at = place === null ? null : placeWords(place);
  if (known === undefined) return at === null ? action : `${action} · ${at}`;
  if (action !== "goTo") return known;
  return at === null ? "Fly" : `${known} ${at}`;
}

const CONDITIONS: ReadonlyMap<string, string> = new Map([
  ["cargoFull", "the hold is full"],
  ["holdEmpty", "the hold is empty"],
  ["noOtherGoods", "no other goods are aboard"],
  ["contractDelivered", "everything is delivered"],
]);

export const loopWords = (condition: string | null): string => (condition === null ? "Repeat" : `Repeat until ${CONDITIONS.get(condition) ?? condition}`);

export const conditionWords = (condition: string): string => CONDITIONS.get(condition) ?? condition;

export const shortWords = (step: RoutineStep): string => ACTIONS.get(step.action)?.short ?? step.action;

/**
 * The ship's own waypoint for a step's place, or null. A contract task's `marketWaypoint` is where the goods are bought,
 * except on the selling steps, where it is where the other goods are sold (`selling`).
 */
function waypointOf(place: string | null, task: ShipTask, selling: boolean): string | null {
  switch (place) {
    case "assignedField":
    case "assignedMarket":
      return task.asteroidWaypoint;
    case "constructionSeller":
      return task.marketWaypoint;
    case "constructionSite":
      return task.destinationWaypoint;
    case "bestMarket":
      return task.marketWaypoint;
    case "contractBuyer":
      return selling ? task.marketWaypoint : null;
    case "contractMarket":
      return selling ? null : task.marketWaypoint;
    case "contractDestination":
      return task.destinationWaypoint;
    default:
      return null;
  }
}

const isSelling = (current: RoutineStep) => current.action === "sellOthers" || current.place === "contractBuyer";

/** A step's words with the ship's places filled in: "Fly to the field C44". */
export function stepWords(step: RoutineStep, current: RoutineStep, task: ShipTask, ship: Ship): string {
  const action = ACTIONS.get(step.action)?.full;
  const place = step.place === null ? null : (PLACES.get(step.place) ?? step.place);
  // A task without the field reads as one without a place.
  const waypoint = waypointOf(step.place, task, isSelling(current)) ?? null;
  const at = waypoint === null ? null : shortSymbol(waypoint, ship.nav.systemSymbol);
  if (action === undefined) return place === null ? step.action : `${step.action} · ${place}`;
  if (step.action !== "goTo") return action;
  if (place === null) return "Fly";
  return at === null ? `${action} ${place}` : `${action} ${place} ${at}`;
}

/** The current step in the "Now" line: "Fly to H58", "Read the market · A1". */
export function nowWords(current: RoutineStep, task: ShipTask, ship: Ship): string {
  const waypoint = waypointOf(current.place, task, isSelling(current)) ?? null;
  if (waypoint === null) return stepWords(current, current, task, ship);
  const at = shortSymbol(waypoint, ship.nav.systemSymbol);
  return current.action === "goTo" ? `Fly to ${at}` : `${stepWords(current, current, task, ship)} · ${at}`;
}
