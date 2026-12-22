import { useState, type ComponentProps } from "react";
import { PlaceToolLayer } from "../components/overview/PlaceToolLayer";
import type { PlaceTool } from "../components/overview/placeTool";
import { WaypointPanel } from "../components/system/WaypointPanel";

/**
 * The waypoint panel with the tool layer it chooses, wired as `MapScreen` wires them (the tool belongs to the pick, the
 * Shipyard tool mounts on its first open): for the tests of the panel and of the Shipyard tab without a whole map. The
 * panel and the layer are the real components; only the map cell around them is missing. Key it by the pick.
 */
export function PlaceHarness(props: Omit<ComponentProps<typeof WaypointPanel>, "tool" | "onTool">) {
  const [state, setState] = useState<{ tool: PlaceTool; yard: boolean }>({ tool: "map", yard: false });
  return (
    <>
      <WaypointPanel {...props} tool={state.tool} onTool={(tool) => { setState((s) => ({ tool, yard: s.yard || tool === "shipyard" })); }} />
      <PlaceToolLayer waypoint={props.waypoint} waypoints={props.waypoints} ships={props.ships.data ?? undefined} tool={state.tool} yardOpened={state.yard} />
    </>
  );
}
