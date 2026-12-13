import { fleetService } from "../api/fleetService";

/**
 * One navigate: orbit first when the ship is docked (the game does not let a docked ship fly), then the navigate.
 * A failed orbit throws before the navigate is sent. Shared by `useShipActions` and the Fleet batch so both send the
 * same calls in the same order.
 */
export async function navigateShip(symbol: string, waypoint: string, orbitFirst: boolean, token: string | null): Promise<void> {
  if (orbitFirst) await fleetService.orbit(symbol, token);
  await fleetService.navigate(symbol, waypoint, token);
}
