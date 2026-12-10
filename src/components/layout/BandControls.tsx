import { AutopilotButton } from "../autopilot/AutopilotButton";
import { OperatorBadge } from "../operator/OperatorBadge";
import { SystemStatus } from "./SystemStatus";
import "./BandControls.css";

/** What sits at the right end of the frame's band, in the spec's order: services, autopilot, operator. */
export function BandControls() {
  return (
    <div className="lcars-band-controls">
      <SystemStatus />
      <AutopilotButton />
      <OperatorBadge />
    </div>
  );
}
