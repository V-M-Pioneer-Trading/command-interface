import type { Route } from "../../routing/route";
import { FleetSection } from "../fleet/FleetSection";
import { Overview } from "./Overview";

/** What the frame shows for a route: Fleet for `fleet`, else Overview (a section nobody built shows Overview too). */
export function SectionCell({ route }: { route: Route }) {
  switch (route.kind) {
    case "section":
      return route.section === "fleet" ? <FleetSection /> : <Overview />;
    case "ship":
      return <Overview />;
  }
}
