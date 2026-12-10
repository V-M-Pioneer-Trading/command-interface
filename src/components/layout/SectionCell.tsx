import type { Route } from "../../routing/route";
import { FleetSection } from "../fleet/FleetSection";
import { ShipSection } from "../ship/ShipSection";
import { Overview } from "./Overview";

/** What the frame shows for a route: Fleet for `fleet`, the Ship screen for a ship, else Overview (a section nobody built shows Overview too). */
export function SectionCell({ route }: { route: Route }) {
  switch (route.kind) {
    case "section":
      return route.section === "fleet" ? <FleetSection /> : <Overview />;
    case "ship":
      return <ShipSection symbol={route.symbol} />;
  }
}
