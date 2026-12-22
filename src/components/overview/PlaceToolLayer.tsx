import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { ShipyardTab } from "../shipyard/ShipyardTab";
import { MarketTool } from "./MarketTool";
import type { PlaceTool } from "./placeTool";
import "./PlaceTools.css";

/**
 * The middle of Overview for a picked place when a tool is chosen: an opaque layer over the map cell (the canvas stays
 * laid out under it). The Market tool mounts only while it shows. The Shipyard tool mounts on its first open
 * (`yardOpened`) and then stays mounted, hidden, so an open Confirm and the chosen type survive a switch; its read is the
 * tool's own mount. Key it by the pick: another place drops both.
 */
export function PlaceToolLayer({
  waypoint,
  waypoints,
  ships,
  tool,
  yardOpened,
}: {
  waypoint: Waypoint;
  waypoints: readonly Waypoint[];
  ships: readonly Ship[] | undefined;
  tool: PlaceTool;
  yardOpened: boolean;
}) {
  if (tool === "map" && !yardOpened) return null;
  return (
    <div className="lcars-overview__tool" hidden={tool === "map"} role="region" aria-label={tool === "market" ? "Market" : "Shipyard"}>
      {tool === "market" && <MarketTool waypoint={waypoint} waypoints={waypoints} ships={ships} />}
      {yardOpened && (
        <div className="lcars-overview__tool-yard" hidden={tool !== "shipyard"}>
          <ShipyardTab symbol={waypoint.symbol} />
        </div>
      )}
    </div>
  );
}
