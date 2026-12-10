import { useState } from "react";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { useAutopilotFacts } from "../autopilot/useAutopilotFacts";
import { ActivityTab } from "./ActivityTab";
import { OverviewMap } from "./OverviewMap";
import { ProblemsTab } from "./ProblemsTab";
import { StatusBand } from "./StatusBand";
import "./OverviewSection.css";

const TABS = ["activity", "problems"] as const;
type Tab = (typeof TABS)[number];

/**
 * `#/overview`, the start screen: the status band over the home system's map and a right panel with two tabs,
 * Activity and Problems. The tab is local state, Activity first, and only the chosen tab mounts, so a tab's reads run
 * only while it shows. The panel scrolls inside itself, never the page.
 */
export function OverviewSection() {
  const [tab, setTab] = useState<Tab>("activity");
  // The same count as the band and the autopilot menu; "—" until the digest answered.
  const { openProblems } = useAutopilotFacts();

  return (
    <div className="lcars-overview">
      <StatusBand />
      <div className="lcars-overview__body">
        <OverviewMap />
        <aside className="lcars-overview__aside">
          <JoinedButtons
            label="Overview"
            accent="tan"
            options={TABS}
            value={tab}
            onChange={setTab}
            labelOf={(t) => (t === "activity" ? "Activity" : `Problems · ${openProblems}`)}
          />
          <Panel title={tab === "activity" ? "Activity" : "Open problems"} accent={tab === "activity" ? "orange" : "lavender"} className="lcars-overview__panel">
            {tab === "activity" ? <ActivityTab /> : <ProblemsTab />}
          </Panel>
        </aside>
      </div>
    </div>
  );
}
