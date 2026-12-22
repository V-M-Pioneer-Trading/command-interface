import { Panel } from "../../common/Panel";
import { statusWhere } from "../../common/statusWords";
import { Helm } from "../Helm";
import { ShipMiniMap } from "../ShipMiniMap";
import type { ShipFacts } from "./facts";
import type { ToolProps, ToolRow } from "./types";

/** Fly row: never dim (the course can be read in every state). */
// eslint-disable-next-line react-refresh/only-export-components -- the tool seam: a tool's pure `row` sits beside its `Middle`, and only dev hot reload cares
export function row({ ship }: ShipFacts): ToolRow {
  const status = ship.nav.status;
  if (status === "IN_TRANSIT") return { subtitle: `${statusWhere("IN_TRANSIT")} ${ship.nav.waypointSymbol}` };
  return { subtitle: `At ${ship.nav.waypointSymbol} · ${ship.nav.flightMode.toLowerCase()}` };
}

/** Today's Helm with its small map beside it, until the Fly part lands. */
export function Middle({ facts, actions }: ToolProps) {
  return (
    <div className="lcars-ship__fly">
      <Helm ship={facts.ship} actions={actions} />
      <Panel title="System" accent="blue" className="lcars-ship__map-panel">
        <ShipMiniMap ship={facts.ship} />
      </Panel>
    </div>
  );
}
