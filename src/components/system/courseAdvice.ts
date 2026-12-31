import type { FlightMode } from "../../api/fleetService";
import type { FlightOption } from "../ship/flightModes";

export const modeWord = (mode: string): string => mode.charAt(0) + mode.slice(1).toLowerCase();

export interface FuelPlaces {
  /** The place the ship is at (short symbol). */
  here: string;
  docked: boolean;
  /** Whether that place has a market at all, and, once its stored market answered, whether it lists FUEL. */
  hasMarket: boolean;
  sells: boolean | undefined;
  /** The nearest other market: whether it sells fuel is not read. */
  nearest: { symbol: string; distance: number } | null;
}

/**
 * The sentence under a course whose own mode does not reach: what is short, which mode does reach, and where fuel
 * would help. Says only what stored data says; undefined while nothing is short.
 */
export function courseAdvice({
  to,
  own,
  options,
  start,
  tank,
  places,
}: {
  to: string;
  own: string;
  options: readonly FlightOption[];
  start: FlightMode | null;
  tank: { current: number; capacity: number };
  places: FuelPlaces;
}): string | undefined {
  const mine = options.find((o) => o.mode === own);
  const need = mine?.fuel ?? 0;
  const short = mine?.short ?? 0;
  if (start !== null && short === 0) return undefined;

  const said: string[] = [];
  if (start === null) {
    said.push(tank.current === 0 ? "The tank is empty." : `No mode reaches ${to} on ${String(tank.current)} fuel.`);
  } else {
    const reach = options.find((o) => o.mode === start)?.fuel ?? 0;
    said.push(`${modeWord(own)} is the ship's mode, but the tank is ${String(short)} short. ${modeWord(start)} reaches ${to} on ${String(reach)} fuel and takes longer.`);
  }

  // Fuel is named only when a full tank would make a wanted mode reach: the own one, or, with nothing reaching, Drift.
  const fits = need <= tank.capacity;
  if (!fits) {
    said.push(`The way is longer than the tank in ${modeWord(own)}: even a full tank is ${String(need - tank.capacity)} short.`);
    if (start !== null) return said.join(" ");
  }
  const then = ` to fly in ${modeWord(fits ? own : "DRIFT")}`;
  const { here, docked, hasMarket, sells, nearest } = places;
  if (sells === true) {
    said.push(docked ? `Refuel here${then}.` : `Fuel is sold at ${here}: dock and refuel${then}.`);
  } else if (hasMarket && sells === undefined) {
    said.push(docked ? `Whether ${here} sells fuel is not read yet.` : `${here} has a market: dock to see whether it sells fuel.`);
  } else {
    said.push(`${here} sells no fuel.`);
    if (nearest !== null) said.push(`The nearest market is at ${nearest.symbol}, ${String(nearest.distance)} units away.`);
  }
  return said.join(" ");
}
