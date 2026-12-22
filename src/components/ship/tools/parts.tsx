import { Panel } from "../../common/Panel";
import { ShipControls } from "../ShipControls";
import { SystemsTab } from "../SystemsTab";
import type { ShipFacts } from "./facts";
import type { ToolProps, ToolRow } from "./types";

/** Parts row: never dim (the Systems view shows the ship in every state). */
// eslint-disable-next-line react-refresh/only-export-components -- the tool seam: a tool's pure `row` sits beside its `Middle`, and only dev hot reload cares
export function row({ ship }: ShipFacts): ToolRow {
  return { subtitle: `${String(ship.modules?.length ?? 0)} modules · ${String(ship.mounts?.length ?? 0)} mounts` };
}

/** The Systems view with "The ship as a whole" (condition, Repair…, Scrap ship…) under the picked part's card. */
export function Middle({ facts, actions }: ToolProps) {
  const { ship, ships, here, credits, shipyard, yard } = facts;
  return (
    <Panel title="Parts" accent="orange" className="lcars-ship__bay">
      <SystemsTab ship={ship} ships={ships} actions={actions} credits={credits} shipyard={shipyard} yard={yard} whole={<ShipControls ship={ship} actions={actions} here={here} />} />
    </Panel>
  );
}
