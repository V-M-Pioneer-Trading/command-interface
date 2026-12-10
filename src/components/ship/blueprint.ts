/** What a part must have to be drawn and explained. */
export interface BlueprintPart {
  symbol: string;
  name: string;
  description: string;
}

export interface BlueprintModule extends BlueprintPart {
  requirements: { slots: number };
}

/** The slice of a ship the blueprint reads: a ship from fleet or one from a shipyard fits both. */
export interface BlueprintParts {
  frame: { moduleSlots: number; mountingPoints: number };
  reactor: BlueprintPart;
  engine: BlueprintPart;
  modules: readonly BlueprintModule[] | null;
  mounts: readonly BlueprintPart[] | null;
}

export interface ModuleCell { kind: "module"; part: BlueprintModule; span: number }
export interface FreeCell { kind: "free" }

export interface Blueprint {
  /** Slots the installed modules need, as the header says `used/total`. May exceed `total` on an over-full ship. */
  used: number;
  total: number;
  /** Cells in order, together exactly `total` wide: a module as wide as its slots, then one free cell per free slot. */
  cells: (ModuleCell | FreeCell)[];
  /** One per mounting point: the installed mount, or null for an empty point. */
  mounts: (BlueprintPart | null)[];
  reactor: BlueprintPart;
  engine: BlueprintPart;
}

/** How many cells a module covers: its `requirements.slots`, at least one so a 0-slot module stays visible. */
const spanOf = (m: BlueprintModule) => Math.max(1, m.requirements.slots);

/**
 * The ship's parts laid out for the Systems tab.
 *
 * shortcut: an over-full ship (more slots needed than the frame has) clips: a module that starts past the last cell
 * is not drawn and the one that crosses it is cut short; the header still shows the real `used/total`. The API
 * does not issue such a ship; upgrade if one ever appears.
 */
export function blueprint(parts: BlueprintParts): Blueprint {
  const total = Math.max(0, parts.frame.moduleSlots);
  const modules = parts.modules ?? [];
  const cells: (ModuleCell | FreeCell)[] = [];
  let covered = 0;
  for (const part of modules) {
    if (covered >= total) break;
    const span = Math.min(spanOf(part), total - covered);
    cells.push({ kind: "module", part, span });
    covered += span;
  }
  for (; covered < total; covered += 1) cells.push({ kind: "free" });

  const installed = parts.mounts ?? [];
  const points = Math.max(0, parts.frame.mountingPoints);
  return {
    used: modules.reduce((sum, m) => sum + spanOf(m), 0),
    total,
    cells,
    mounts: Array.from({ length: points }, (_, i) => installed[i] ?? null),
    reactor: parts.reactor,
    engine: parts.engine,
  };
}
