import { fleetService, type FlightMode } from "../api/fleetService";

/**
 * One navigate: orbit first when the ship is docked (the game does not let a docked ship fly), then the flight mode when
 * one is given (the operator picked a mode other than the ship's own), then the navigate. A failed orbit throws before
 * the mode is set and a failed mode before the navigate is sent. Shared by `useShipActions` and the Fleet batch so both send the
 * same calls in the same order.
 */
export async function navigateShip(symbol: string, waypoint: string, orbitFirst: boolean, token: string | null, flightMode?: FlightMode): Promise<void> {
  if (orbitFirst) await fleetService.orbit(symbol, token);
  if (flightMode !== undefined) await fleetService.setFlightMode(symbol, flightMode, token);
  await fleetService.navigate(symbol, waypoint, token);
}
