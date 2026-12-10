import { useState } from "react";
import { SelectionProvider } from "../../context/SelectionProvider";
import { useContractsQuery } from "../../hooks/queries";
import { BUILT_SECTIONS, useRoute } from "../../routing/route";
import { PANEL_ORDER, computeTogglePanelOffsets, type PanelKey } from "../../utils/togglePanelLayout";
import { AgentStats } from "./AgentStats";
import { AlertBanner } from "./AlertBanner";
import { BandControls } from "./BandControls";
import { Overview } from "./Overview";
import { SectionMenu } from "./SectionMenu";
import { ContractsPanel } from "../contracts/ContractsPanel";
import { AutopilotPanel } from "../autopilot/AutopilotPanel";
import { ObservabilityPanel } from "../observability/ObservabilityPanel";
import { KnobEditor } from "../knobs/KnobEditor";
import "./Frame.css";

/**
 * The L-shaped LCARS frame: elbow, band along the top, menu down the left. The same on every section; only the
 * section cell changes. The toggle overlays live here, outside the scrolling section cell, so it cannot clip them.
 */
export function Frame() {
  const route = useRoute();
  // A section nobody built yet shows Overview, and Overview stays the lit menu block.
  const current = BUILT_SECTIONS.includes(route) ? route : "overview";

  const { data: contracts } = useContractsQuery();
  const [openPanels, setOpenPanels] = useState<Partial<Record<PanelKey, boolean>>>({});
  const togglePanel = (key: PanelKey) => { setOpenPanels((prev) => ({ ...prev, [key]: !prev[key] })); };

  const activeContractCount = contracts?.filter((c) => c.accepted && !c.fulfilled).length ?? 0;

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
          <BandControls contractCount={activeContractCount} openPanels={openPanels} onTogglePanel={togglePanel} />
        </header>
        <div className="lcars-frame__side">
          <SectionMenu current={current} />
          <div className="lcars-frame__peach" />
        </div>
        <div className="lcars-frame__stats">
          <AgentStats />
        </div>
        <main className="lcars-frame__section">
          {/* Every route shows Overview until its section is built; each section ticket adds its branch here and its id to BUILT_SECTIONS. */}
          <Overview />
        </main>
        {openPanels.contracts && <ContractsPanel {...panelProps("contracts")} />}
        {openPanels.autopilot && <AutopilotPanel {...panelProps("autopilot")} />}
        {openPanels.observability && <ObservabilityPanel {...panelProps("observability")} />}
        {openPanels.knobs && <KnobEditor {...panelProps("knobs")} />}
      </div>
    </SelectionProvider>
  );
}
