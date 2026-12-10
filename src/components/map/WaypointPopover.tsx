import type { Waypoint } from "../../api/navigationService";
import { WaypointTrade } from "./WaypointTrade";

/** Overview's popover for a waypoint clicked on the map: symbol, type, traits, and its market and shipyard. */
export function WaypointPopover({ waypoint, onClose }: { waypoint: Waypoint; onClose: () => void }) {
  const traitSymbols = waypoint.traits.map((t) => t.symbol);

  return (
    <div className="lcars-waypoint-popover">
      <button type="button" className="lcars-waypoint-popover__close" onClick={onClose}>
        ×
      </button>
      <h3>{waypoint.symbol}</h3>
      <div className="lcars-waypoint-popover__type">{waypoint.type}</div>
      {traitSymbols.length > 0 && (
        <div className="lcars-waypoint-popover__traits">{traitSymbols.join(", ")}</div>
      )}
      <WaypointTrade waypoint={waypoint} />
    </div>
  );
}
