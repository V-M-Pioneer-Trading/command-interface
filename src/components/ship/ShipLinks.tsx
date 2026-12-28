import type { Ship } from "../../api/agentService";
import { shipHref, systemHref } from "../../routing/route";
import "../common/JoinedButtons.css";
import "./ShipLinks.css";

/**
 * The two ways from a ship: its own screen, and Overview's map of the system it is in with it picked (meta#405). Plain
 * links, joined like a block group. The system is the ship's own, never read from the place shown.
 */
export function ShipLinks({ ship }: { ship: Pick<Ship, "symbol" | "nav"> }) {
  return (
    <div className="lcars-joined lcars-joined--tan lcars-ship-links">
      <a className="lcars-joined__block" href={shipHref(ship.symbol)}>Open ship ›</a>
      <a className="lcars-joined__block" href={systemHref(ship.nav.systemSymbol, ship.symbol)}>Show on map ›</a>
    </div>
  );
}
