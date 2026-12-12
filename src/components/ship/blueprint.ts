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
export const spanOf = (m: BlueprintModule) => (Number.isFinite(m.requirements.slots) ? Math.max(1, m.requirements.slots) : 1);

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

/** A run of rows in one bay column, drawing `cells[cell]`. A module split over both columns has several pieces. */
export interface BayPiece { cell: number; column: 0 | 1; row: number; rows: number }

export interface Bay {
  /** Rows per column: the left column takes the odd slot. */
  rows: [number, number];
  /** Every bay cell covered once, column by column, top down. */
  pieces: BayPiece[];
}

/**
 * The module bay as two columns, from `blueprint()`'s `cells` in order: a module takes `span` free rows in one
 * column, the first column where they fit, the top-most spot; a module that fits no single column takes the
 * first free cells column by column. Free cells fill what is left.
 */
export function bayLayout({ total, cells }: Pick<Blueprint, "total" | "cells">): Bay {
  const rows: [number, number] = [Math.ceil(total / 2), Math.floor(total / 2)];
  const grid = rows.map((n) => Array.from<number | null>({ length: n }).fill(null));
  const free = (c: number, r: number) => grid[c]?.[r] === null;
  const set = (c: number, r: number, cell: number) => { const col = grid[c]; if (col) col[r] = cell; };
  const fits = (c: number, r: number, span: number) => Array.from({ length: span }, (_, k) => r + k).every((q) => free(c, q));

  cells.forEach((cell, i) => {
    if (cell.kind !== "module") return;
    for (const c of [0, 1]) {
      for (let r = 0; r + cell.span <= (rows[c] ?? 0); r += 1) {
        if (!fits(c, r, cell.span)) continue;
        for (let k = 0; k < cell.span; k += 1) set(c, r + k, i);
        return;
      }
    }
    let left = cell.span;
    for (const c of [0, 1]) for (let r = 0; r < (rows[c] ?? 0) && left > 0; r += 1) if (free(c, r)) { set(c, r, i); left -= 1; }
  });

  const freeCells = cells.flatMap((cell, i) => (cell.kind === "free" ? [i] : []));
  const pieces: BayPiece[] = [];
  for (const column of [0, 1] as const) {
    const col = grid[column] ?? [];
    for (let row = 0; row < col.length; ) {
      const cell = col[row] ?? null;
      if (cell === null) {
        pieces.push({ cell: freeCells.shift() ?? -1, column, row, rows: 1 });
        row += 1;
        continue;
      }
      let n = 1;
      while (col[row + n] === cell) n += 1;
      pieces.push({ cell, column, row, rows: n });
      row += n;
    }
  }
  return { rows, pieces };
}
