import { FLIGHT_MODES, type FlightMode } from "../../api/fleetService";
import type { ShipAction } from "../../hooks/useShipActions";

/** One mode for one course: the fuel it takes and how much of it the tank lacks (0 = it reaches); null while the distance is not known. */
export interface FlightOption {
  mode: FlightMode;
  fuel: number | null;
  short: number | null;
}

/** The fastest first: what "the fastest mode that reaches" means. */
const FASTEST: readonly FlightMode[] = ["BURN", "CRUISE", "STEALTH", "DRIFT"];

/**
 * The game's rule as automation-service plans with it (`hopFuel` and `straightFuel` in its `routeCost.ts`): Cruise and
 * Stealth the distance (whole units, at least 1), Burn twice that, Drift 1; a ship with no tank burns nothing.
 * `distance` is the real one from the raw x/y (`distanceUnits`), never a layout distance. Judged on what is aboard now.
 */
export function flightOptions(distance: number | null, tank: { current: number; capacity: number }): FlightOption[] {
  return FLIGHT_MODES.map((mode) => {
    if (distance === null) return { mode, fuel: null, short: null };
    const units = Math.max(1, Math.round(distance));
    const burnt = mode === "DRIFT" ? 1 : mode === "BURN" ? 2 * units : units;
    const fuel = tank.capacity === 0 ? 0 : burnt;
    return { mode, fuel, short: Math.max(0, fuel - tank.current) };
  });
}

/** The mode chosen at the start: the ship's own when it reaches (or the distance is not known), else the fastest that does; null when none does. */
export function startingMode(own: string, options: readonly FlightOption[]): FlightMode | null {
  const reaching = (mode: string) => options.find((o) => o.mode === mode && (o.short ?? 0) === 0)?.mode;
  return reaching(own) ?? FASTEST.find((m) => reaching(m) !== undefined) ?? null;
}

/** What "Fly there" sends: orbit first when docked, the mode only when it is not the ship's own, then navigate. The ship stays in that mode. */
export function flyAction(nav: { status: string; flightMode: string }, waypointSymbol: string, mode: FlightMode | null): ShipAction {
  const flightMode = mode !== null && mode !== nav.flightMode ? { flightMode: mode } : {};
  return { kind: "navigate", waypointSymbol, orbitFirst: nav.status === "DOCKED", ...flightMode };
}
