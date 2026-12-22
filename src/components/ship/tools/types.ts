import type { ShipActions } from "../../../hooks/useShipActions";
import type { ShipTool } from "../../../routing/route";
import type { ShipFacts } from "./facts";
import type { Work } from "./useWork";

/** What a tool's row says: its state as a subtitle, and `dim` (the reason) when no control of the tool can act in the ship's state. */
export interface ToolRow {
  subtitle: string;
  dim?: string;
}

/** The course the screen holds (the destination picked on the Fly map), and the way for a tool to set it and to open another tool. */
export interface Course {
  destination: string | null;
  setDestination: (symbol: string | null) => void;
  openTool: (tool: ShipTool) => void;
}

export interface ToolProps {
  facts: ShipFacts;
  actions: ShipActions;
  course: Course;
  /** The Work tool's model, built once by `ShipScreen`: the Work card and the Work row read the same one. */
  work: Work;
}
