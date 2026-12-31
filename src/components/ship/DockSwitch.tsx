import type { ShipActions } from "../../hooks/useShipActions";
import { PillButton } from "../common/PillButton";

/** The one switch that applies to a ship's state (Go to orbit / Dock), none under way: the Ship screen's right panel and the map's ship panel. */
export function DockSwitch({ status, actions }: { status: string; actions: ShipActions }) {
  const { act, blocked } = actions;
  if (status === "IN_TRANSIT") return null;
  return (
    <PillButton
      accent="blue"
      disabled={blocked !== null}
      title={blocked ?? undefined}
      onClick={() => { act({ kind: status === "DOCKED" ? "orbit" : "dock" }); }}
    >
      {status === "DOCKED" ? "Go to orbit" : "Dock"}
    </PillButton>
  );
}
