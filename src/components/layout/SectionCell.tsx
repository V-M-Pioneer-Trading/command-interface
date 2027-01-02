import type { Route } from "../../routing/route";
import { AutopilotSection } from "../autopilot/AutopilotSection";
import { ContractsSection } from "../contracts/ContractsSection";
import { FleetSection } from "../fleet/FleetSection";
import { RoutesSection } from "../fleet/RoutesSection";
import { ShipSection } from "../ship/ShipSection";
import { OverviewSection } from "../overview/OverviewSection";
import { TradingSection } from "../trading/TradingSection";

/** What the frame shows for a route: Fleet for `fleet`, Fleet at one waypoint for a `fleet` route, its Routes view for `routes`, Contracts for `contracts`, the Autopilot section on its tab, the Ship screen for a ship, the one map (Overview) on that system for a system, else the Overview section (a section nobody built shows it too). */
export function SectionCell({ route }: { route: Route }) {
  switch (route.kind) {
    case "section":
      switch (route.section) {
        case "fleet":
          return <FleetSection />;
        case "trading":
          return <TradingSection />;
        case "contracts":
          return <ContractsSection />;
        default:
          return <OverviewSection system={null} />;
      }
    case "ship":
      return <ShipSection symbol={route.symbol} tool={route.tool} />;
    case "system":
      return <OverviewSection system={route.symbol} ship={route.ship} place={route.place} />;
    case "fleet":
      return <FleetSection key={route.waypoint} waypoint={route.waypoint} />;
    case "routes":
      return <RoutesSection />;
    case "autopilot":
      return <AutopilotSection tab={route.tab} modelAsked={route.knobClass === "model"} routine={route.routine} />;
  }
}
