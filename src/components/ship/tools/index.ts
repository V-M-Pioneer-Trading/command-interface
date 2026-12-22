import type { ComponentType } from "react";
import { SHIP_TOOLS, type ShipTool } from "../../../routing/route";
import * as cargo from "./cargo";
import * as fly from "./fly";
import * as parts from "./parts";
import * as work from "./work";
import type { ToolProps, ToolRow } from "./types";
import type { ShipFacts } from "./facts";
import type { Work } from "./useWork";

export type { ToolProps, ToolRow } from "./types";

const TOOLS: Record<ShipTool, { label: string; row: (facts: ShipFacts, work: Work) => ToolRow; Middle: ComponentType<ToolProps> }> = {
  fly: { label: "Fly", ...fly },
  work: { label: "Work", ...work },
  cargo: { label: "Cargo", ...cargo },
  parts: { label: "Parts", ...parts },
};

/** The tools in the order of the rows. */
export const toolList = SHIP_TOOLS.map((tool) => ({ tool, ...TOOLS[tool] }));
export const toolOf = (tool: ShipTool) => TOOLS[tool];
