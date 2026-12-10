import { useState } from "react";
import { SelectionProvider } from "../../context/SelectionProvider";
import { useContractsQuery } from "../../hooks/queries";
import { menuSectionOf, useRoute, type Section } from "../../routing/route";
import { PANEL_LABELS, PANEL_ORDER, computeTogglePanelOffsets, type PanelKey } from "../../utils/togglePanelLayout";
import { AgentStats } from "./AgentStats";
import { AlertBanner } from "./AlertBanner";
import { BandControls } from "./BandControls";
import { SectionCell } from "./SectionCell";
import { SectionMenu } from "./SectionMenu";
import { JoinedToggles } from "../common/JoinedButtons";
import { ContractsPanel } from "../contracts/ContractsPanel";
import { useContractGroups } from "../contracts/useContractGroups";
import "./Frame.css";

/** The menu with the count of running contracts. Its own component, so the shared clock's tick re-renders the menu and not the frame, the section or the map. */
function Menu({ current }: { current: Section | null }) {
  const { runningCount } = useContractGroups();
  return <SectionMenu current={current} runningContracts={runningCount} />;
}

/**
 * The L-shaped LCARS frame: elbow, band along the top, menu down the left. The same on every section; only the
 * section cell changes. The toggle overlays live here, beside the scrolling section cell in the same stage, so it
 * cannot clip them and they hang from the top of the section area: they never cover the band, the stats or the Panels row.
 */
export function Frame() {
  const route = useRoute();
  // The menu lights the route's section (every Autopilot tab lights Autopilot); a ship or a system has none. A section
  // nobody built yet is already Overview here (`useRoute`).
  const current = menuSectionOf(route);

  const { data: contracts } = useContractsQuery();
  const [openPanels, setOpenPanels] = useState<Partial<Record<PanelKey, boolean>>>({});
  const togglePanel = (key: PanelKey) => { setOpenPanels((prev) => ({ ...prev, [key]: !prev[key] })); };

  const activeContractCount = contracts?.filter((c) => c.accepted && !c.fulfilled).length ?? 0;
  // Contracts is the only panel left, and its button carries the count of active contracts.
  const panelLabel = (key: PanelKey) =>
    activeContractCount ? `${PANEL_LABELS[key]} (${String(activeContractCount)})` : PANEL_LABELS[key];

  const offsets = computeTogglePanelOffsets(new Set(PANEL_ORDER.filter((k) => openPanels[k])));
  const panelProps = (key: PanelKey) => ({
    onClose: () => { togglePanel(key); },
    style: { right: `${String(offsets[key])}rem` },
  });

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
        {/* Its own grid row, not inside the section cell: that is a one-row grid, so a second child would starve the map. */}
        {current === "overview" && (
          <div className="lcars-frame__panels">
            <JoinedToggles
              label="Panels"
              items={PANEL_ORDER.map((key) => ({ key, label: panelLabel(key), pressed: Boolean(openPanels[key]) }))}
              onToggle={togglePanel}
            />
          </div>
        )}
        <div className="lcars-frame__stage">
          <main className="lcars-frame__section">
            {/* Each section ticket adds its branch in SectionCell and its id to BUILT_SECTIONS; a route with a parameter adds an arm to `Route`. */}
            <SectionCell route={route} />
          </main>
          {openPanels.contracts && <ContractsPanel {...panelProps("contracts")} />}
        </div>
      </div>
    </SelectionProvider>
  );
}
