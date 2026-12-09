import { useAutopilotStatusQuery } from "../../hooks/queries";
import { PANEL_ORDER, type PanelKey } from "../../utils/togglePanelLayout";
import type { Accent } from "../common/accent";
import { PillButton } from "../common/PillButton";
import { SystemStatus } from "./SystemStatus";
import { OperatorBadge } from "../operator/OperatorBadge";
import "./BandControls.css";

// Keyed by the panel keys in utils/togglePanelLayout.ts, which is what decides
// where each open panel is drawn — a button here with no entry there would open
// a panel at an undefined offset.
const PANEL_BUTTONS: Record<PanelKey, { label: string; accent: Accent }> = {
  contracts: { label: "Contracts", accent: "lavender" },
  autopilot: { label: "Autopilot", accent: "orange" },
  observability: { label: "Observability", accent: "blue" },
  knobs: { label: "Knobs", accent: "tan" },
};

/** What sits in the frame's band: operator sign-in, service status and the four toggle-panel buttons. */
export function BandControls({
  contractCount,
  openPanels,
  onTogglePanel,
}: {
  contractCount: number;
  openPanels: Partial<Record<PanelKey, boolean>>;
  onTogglePanel: (key: PanelKey) => void;
}) {
  const { data: autopilotStatus } = useAutopilotStatusQuery();

  return (
    <div className="lcars-band-controls">
      <OperatorBadge />
      <SystemStatus />
      {PANEL_ORDER.map((key) => {
        const { label, accent } = PANEL_BUTTONS[key];
        const isAutopilot = key === "autopilot";
        const status = isAutopilot ? autopilotStatus?.status : null;
        return (
          <PillButton
            key={key}
            accent={isAutopilot && status === "armed" ? "green" : accent}
            onClick={() => { onTogglePanel(key); }}
          >
            {label}
            {key === "contracts" && contractCount ? ` (${String(contractCount)})` : ""}
            {status ? ` (${status})` : ""}
            {openPanels[key] ? " ▲" : " ▼"}
          </PillButton>
        );
      })}
    </div>
  );
}
