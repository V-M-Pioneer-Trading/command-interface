import type { Section } from "../../routing/route";
import { FleetSection } from "../fleet/FleetSection";
import { Overview } from "./Overview";

/** The section the frame shows: Fleet for `fleet`, else Overview (a section nobody built yet shows Overview too). */
export function SectionCell({ current }: { current: Section }) {
  return current === "fleet" ? <FleetSection /> : <Overview />;
}
