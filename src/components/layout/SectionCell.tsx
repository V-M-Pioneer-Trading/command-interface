import type { Route } from "../../routing/route";
import { AutopilotSection } from "../autopilot/AutopilotSection";
import { ContractsSection } from "../contracts/ContractsSection";
import { FleetSection } from "../fleet/FleetSection";
import { ShipSection } from "../ship/ShipSection";
import { ShipyardSection } from "../shipyard/ShipyardSection";
import { SystemSection } from "../system/SystemSection";
import { OverviewSection } from "../overview/OverviewSection";

/** What the frame shows for a route: Fleet for `fleet`, Fleet at one waypoint for a `fleet` route, Contracts for `contracts`, the Autopilot section on its tab, the Ship screen for a ship, the System map for a system, the Shipyard section for a waypoint's yard, else the Overview section (a section nobody built shows it too). */
export function SectionCell({ route }: { route: Route }) {
  switch (route.kind) {
    case "section":
      switch (route.section) {
        case "fleet":
          return <FleetSection />;
        case "contracts":
          return <ContractsSection />;
        default:
          return <OverviewSection />;
      }
    case "ship":
      return <ShipSection symbol={route.symbol} />;
    case "system":
      return <SystemSection symbol={route.symbol} />;
    case "shipyard":
      return <ShipyardSection symbol={route.symbol} />;
    case "fleet":
      return <FleetSection key={route.waypoint} waypoint={route.waypoint} />;
    case "autopilot":
      return <AutopilotSection tab={route.tab} />;
  }
}
