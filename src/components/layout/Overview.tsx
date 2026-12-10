import { useAgentQuery } from "../../hooks/queries";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { FleetList } from "../fleet/FleetList";
import { SystemMap } from "../map/SystemMap";
import { ShipDetailPanel } from "../shipDetail/ShipDetailPanel";
import { ChatStub } from "../chat/ChatStub";
import "./Overview.css";

/** The Overview section: fleet list, map and ship detail (today's dashboard body, inside the frame). */
export function Overview() {
  const { data: agent } = useAgentQuery();
  const systemSymbol = systemSymbolFromWaypoint(agent?.headquarters);

  return (
    <div className="lcars-overview">
      <div className="lcars-overview__fleet">
        <FleetList />
      </div>
      <div className="lcars-overview__map">
        <SystemMap systemSymbol={systemSymbol} />
      </div>
      <div className="lcars-overview__detail">
        <ShipDetailPanel />
      </div>
      <div className="lcars-overview__chat">
        <ChatStub />
      </div>
    </div>
  );
}
