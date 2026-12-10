import type { Route } from "../../routing/route";
import { AutopilotSection } from "../autopilot/AutopilotSection";
import { FleetSection } from "../fleet/FleetSection";
import { ShipSection } from "../ship/ShipSection";
import { SystemSection } from "../system/SystemSection";
import { Overview } from "./Overview";

/** What the frame shows for a route: Fleet for `fleet`, the Autopilot section on its tab, the Ship screen for a ship, the System map for a system, else Overview (a section nobody built shows Overview too). */
export function SectionCell({ route }: { route: Route }) {
  switch (route.kind) {
    case "section":
      return route.section === "fleet" ? <FleetSection /> : <Overview />;
    case "ship":
      return <ShipSection symbol={route.symbol} />;
    case "system":
      return <SystemSection symbol={route.symbol} />;
    case "autopilot":
      return <AutopilotSection tab={route.tab} />;
  }
}
