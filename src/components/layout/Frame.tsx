import { SelectionProvider } from "../../context/SelectionProvider";
import { menuSectionOf, useRoute, type Section } from "../../routing/route";
import { AgentStats } from "./AgentStats";
import { AlertBanner } from "./AlertBanner";
import { BandControls } from "./BandControls";
import { SectionCell } from "./SectionCell";
import { SectionMenu } from "./SectionMenu";
import { useContractGroups } from "../contracts/useContractGroups";
import "./Frame.css";

/** The menu with the count of running contracts. Its own component, so the shared clock's tick re-renders the menu and not the frame, the section or the map. */
function Menu({ current }: { current: Section | null }) {
  const { runningCount } = useContractGroups();
  return <SectionMenu current={current} runningContracts={runningCount} />;
}

/**
 * The L-shaped LCARS frame: elbow, band along the top, menu down the left. The same on every section; only the
 * section cell changes. Grid rows: band, stats, stage (the section cell).
 */
export function Frame() {
  const route = useRoute();
  // The menu lights the route's section (every Autopilot tab lights Autopilot); a ship or a system has none. A section
  // nobody built yet is already Overview here (`useRoute`).
  const current = menuSectionOf(route);

  return (
    <SelectionProvider>
      <div className="lcars-frame">
        <AlertBanner />
        <div className="lcars-frame__elbow" />
        <header className="lcars-frame__band">
          <div className="lcars-frame__filler" />
          <div className="lcars-frame__block lcars-frame__block--peach" />
          <div className="lcars-frame__block lcars-frame__block--blue" />
          <BandControls />
        </header>
        <div className="lcars-frame__side">
          <Menu current={current} />
          <div className="lcars-frame__peach" />
        </div>
        <div className="lcars-frame__stats">
          <AgentStats />
        </div>
        <div className="lcars-frame__stage">
          <main className="lcars-frame__section">
            {/* Each section ticket adds its branch in SectionCell and its id to BUILT_SECTIONS; a route with a parameter adds an arm to `Route`. */}
            <SectionCell route={route} />
          </main>
        </div>
      </div>
    </SelectionProvider>
  );
}
