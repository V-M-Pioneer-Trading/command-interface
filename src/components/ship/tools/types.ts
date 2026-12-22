import type { ShipActions } from "../../../hooks/useShipActions";
import type { ShipFacts } from "./facts";

/** What a tool's row says: its state as a subtitle, and `dim` (the reason) when no control of the tool can act in the ship's state. */
export interface ToolRow {
  subtitle: string;
  dim?: string;
}

export interface ToolProps {
  facts: ShipFacts;
  actions: ShipActions;
}
