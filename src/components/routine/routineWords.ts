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
]);

const PLACES: ReadonlyMap<string, string> = new Map([
  ["assignedField", "the field"],
  ["assignedMarket", "the market"],
  ["bestMarket", "the best market"],
  ["contractBuyer", "a market for the other goods"],
  ["contractMarket", "the market"],
  ["contractDestination", "the delivery point"],
]);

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
