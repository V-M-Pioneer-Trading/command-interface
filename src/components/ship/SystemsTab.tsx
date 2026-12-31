import { useMemo, useState, type ReactNode } from "react";
import type { Ship } from "../../api/agentService";
import type { Shipyard } from "../../api/navigationService";
import type { ShipActions } from "../../hooks/useShipActions";
import { PartGlyph } from "../common/SpriteIcon";
import { bayLayout, blueprint, spanOf, type Blueprint } from "./blueprint";
import { OutfitPanel, type OutfitTarget } from "./OutfitPanel";

/** What is picked, shared by the blueprint and the lists: a module (its index in the ship's modules), a free bay cell (its index in `cells`), a mounting point, the reactor or the engine. */
type Pick =
  | { kind: "module"; index: number }
  | { kind: "free"; cell: number }
  | { kind: "mount"; index: number }
  | { kind: "reactor" }
  | { kind: "engine" };

const keyOf = (p: Pick) => (p.kind === "free" ? `free-${String(p.cell)}` : "index" in p ? `${p.kind}-${String(p.index)}` : p.kind);
const same = (a: Pick | null, b: Pick) => a !== null && keyOf(a) === keyOf(b);
const slotsWord = (n: number) => `${String(n)} ${n === 1 ? "slot" : "slots"}`;

/** What the detail card says about a pick: heading, kind line, description. */
function describe(pick: Pick, ship: Ship, plan: Blueprint): { name: string; kind: string; text: string } | null {
  switch (pick.kind) {
    case "module": {
      const part = ship.modules?.[pick.index];
      return part ? { name: part.name, kind: `Module · takes ${String(spanOf(part))} of ${String(plan.total)} slots`, text: part.description } : null;
    }
    case "free": {
      const free = plan.cells.filter((c) => c.kind === "free").length;
      return { name: "Free slot", kind: `Module bay · ${String(free)} of ${String(plan.total)} slots free`, text: "A module slot with nothing installed." };
    }
    case "mount": {
      const where = `Mount ${String(pick.index + 1)} of ${String(plan.mounts.length)}`;
      const part = plan.mounts[pick.index];
      return part
        ? { name: part.name, kind: where, text: part.description }
        : { name: "Free mounting point", kind: `${where} · free`, text: "A mounting point with nothing installed." };
    }
    case "reactor":
      return { name: plan.reactor.name, kind: "Reactor", text: plan.reactor.description };
    case "engine":
      return { name: plan.engine.name, kind: "Engine", text: plan.engine.description };
  }
}

/** The symbol of the picked part; `undefined` for a free cell or point. */
function symbolOf(pick: Pick, ship: Ship, plan: Blueprint): string | undefined {
  switch (pick.kind) {
    case "module":
      return ship.modules?.[pick.index]?.symbol;
    case "mount":
      return plan.mounts[pick.index]?.symbol;
    case "free":
      return undefined;
    case "reactor":
    case "engine":
      return plan[pick.kind].symbol;
  }
}

/**
 * Where mounting point `i` sits on the ship grid (columns: left points, two bay columns, right points; row 1 is the
 * nose, the bay starts at row 2): the first at the nose, the rest in left / right pairs down the hull. Never runs out:
 * a frame with more points than the bay has rows draws them further down beside the tail.
 */
const pointAt = (i: number) =>
  i === 0 ? { gridColumn: "2 / 4", gridRow: "1" } : { gridColumn: i % 2 === 1 ? "1" : "4", gridRow: String(1 + Math.ceil(i / 2)) };

/** What the picked part can do: remove the installed module or mount, or install a hold part into a free cell or point. Reactor and engine: nothing. */
function targetOf(pick: Pick, ship: Ship, plan: Blueprint): OutfitTarget | null {
  switch (pick.kind) {
    case "module": {
      const part = ship.modules?.[pick.index];
      return part ? { op: "remove", kind: "module", index: pick.index, symbol: part.symbol, name: part.name } : null;
    }
    case "mount": {
      const part = plan.mounts[pick.index];
      return part ? { op: "remove", kind: "mount", index: pick.index, symbol: part.symbol, name: part.name } : { op: "install", kind: "mount" };
    }
    case "free":
      return { op: "install", kind: "module" };
    case "reactor":
    case "engine":
      return null;
  }
}

/**
 * The Systems view of the Parts tool: the ship's blueprint beside the detail card and the parts lists. The picked part's card carries its
 * outfitting controls (`OutfitPanel`, rules in `outfit.ts`); the pick resets after every success, so an index pick never
 * points at a part that moved. `yard` is the stored yard read of the ship's waypoint (fee only), `shipyard` whether that
 * waypoint has the trait.
 */
export function SystemsTab({ ship, ships, actions, credits, shipyard, yard, whole }: {
  ship: Ship;
  ships: readonly Ship[];
  actions: ShipActions;
  credits: number | undefined;
  shipyard: "unknown" | "yes" | "no";
  yard: Shipyard | undefined;
  /** The ship as a whole (condition, Repair, Scrap): drawn under the part's card, with or without a pick. */
  whole?: ReactNode;
}) {
  const plan = useMemo(() => blueprint(ship), [ship]);
  const bay = useMemo(() => bayLayout(plan), [plan]);
  const [picked, setPicked] = useState<Pick | null>(null);
  const tail = bay.rows[0] + 2;
  const card = picked && describe(picked, ship, plan);
  const target = picked && targetOf(picked, ship, plan);
  const at = (pick: Pick) => ({
    "aria-pressed": same(picked, pick),
    onClick: () => { setPicked(pick); },
  });
  const cls = (pick: Pick, base: string) => `${base}${same(picked, pick) ? " is-chosen" : ""}`;
  const cell = (pick: Pick, modifier: string) => cls(pick, `lcars-blueprint__cell lcars-blueprint__cell--${modifier}`);
  const row = (pick: Pick, modifier: string) => cls(pick, `lcars-blueprint__row lcars-blueprint__row--${modifier}`);
  const modules = ship.modules ?? [];
  const installedMounts = plan.mounts.flatMap((m, i) => (m ? [{ part: m, index: i }] : []));

  return (
    <div className="lcars-blueprint">
      <div className="lcars-blueprint__plan">
        <div className="lcars-blueprint__ship">
          <div className="lcars-blueprint__hull" aria-hidden="true" style={{ gridColumn: "2 / 4", gridRow: `1 / ${String(tail + 2)}` }} />
          <ul className="lcars-blueprint__bay" aria-label="Module slots">
            {bay.pieces.map((piece) => {
              const c = plan.cells[piece.cell];
              const pick: Pick = c?.kind === "module" ? { kind: "module", index: piece.cell } : { kind: "free", cell: piece.cell };
              return (
                <li
                  key={`${String(piece.column)}-${String(piece.row)}`}
                  style={{ gridColumn: String(piece.column + 2), gridRow: `${String(piece.row + 2)} / span ${String(piece.rows)}` }}
                >
                  <button type="button" className={cell(pick, c?.kind === "module" ? "module" : "free")} {...at(pick)}>
                    {c?.kind === "module" ? (
                      // Under one another in a module of several rows, beside one another in one row.
                      <span className={`lcars-blueprint__part${piece.rows > 1 ? " lcars-blueprint__part--tall" : ""}`}>
                        <PartGlyph symbol={c.part.symbol} scale={2} />
                        <span>{c.part.name}</span>
                      </span>
                    ) : (
                      "Free"
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <ul className="lcars-blueprint__points" aria-label="Mounting points">
            {plan.mounts.map((mount, i) => {
              const pick: Pick = { kind: "mount", index: i };
              return (
                <li key={`mount-${String(i)}`} style={pointAt(i)}>
                  <button
                    type="button"
                    className={cell(pick, mount ? "mount lcars-blueprint__cell--point" : "free lcars-blueprint__cell--point")}
                    aria-label={`Mount ${String(i + 1)} · ${mount ? mount.name : "free"}`}
                    {...at(pick)}
                  >
                    <span className="lcars-blueprint__part">
                      <PartGlyph symbol={mount?.symbol} scale={2} />
                      {i + 1}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" className={cell({ kind: "reactor" }, "reactor")} style={{ gridColumn: "2 / 4", gridRow: String(tail) }} {...at({ kind: "reactor" })}>
            <span className="lcars-blueprint__part">
              <PartGlyph symbol={plan.reactor.symbol} scale={2} />
              <span>Reactor · {plan.reactor.name}</span>
            </span>
          </button>
          <button type="button" className={cell({ kind: "engine" }, "engine")} style={{ gridColumn: "2 / 4", gridRow: String(tail + 1) }} {...at({ kind: "engine" })}>
            <span className="lcars-blueprint__part">
              <PartGlyph symbol={plan.engine.symbol} scale={2} />
              <span>Engine · {plan.engine.name}</span>
            </span>
          </button>
        </div>
        <p className="lcars-blueprint__head">
          Module slots <strong>{plan.used}/{plan.total}</strong> · mounting points <strong>{installedMounts.length}/{plan.mounts.length}</strong>
        </p>
      </div>
      <div className="lcars-blueprint__side">
        <div className="lcars-blueprint__detail" aria-live="polite">
          {card ? (
            <>
              <div className="lcars-blueprint__title">
                <PartGlyph symbol={symbolOf(picked, ship, plan)} scale={6} />
                <div>
                  <h3 className="lcars-blueprint__name">{card.name}</h3>
                  <p className="lcars-blueprint__kind">{card.kind}</p>
                </div>
              </div>
              <p>{card.text}</p>
              {target && (
                <OutfitPanel
                  key={`${keyOf(picked)}:${target.op === "remove" ? target.symbol : ""}`}
                  ctx={{ ship, fleet: ships, yard, shipyard, credits, blocked: actions.blocked }}
                  target={target}
                  actions={actions}
                  onDone={() => { setPicked(null); }}
                />
              )}
            </>
          ) : (
            <p className="lcars-ship__hint">Click a part to see what it is.</p>
          )}
        </div>
        {whole}
        <div className="lcars-blueprint__lists">
          <section className="lcars-blueprint__list">
            <h4 className="lcars-blueprint__list-title lcars-blueprint__list-title--mount">
              Mounts · {installedMounts.length} of {plan.mounts.length}
            </h4>
            <ul aria-label="Installed mounts">
              {installedMounts.length === 0 && <li className="lcars-blueprint__empty">Nothing mounted</li>}
              {installedMounts.map(({ part, index }) => (
                <li key={`mount-${String(index)}`}>
                  <button type="button" className={row({ kind: "mount", index }, "mount")} {...at({ kind: "mount", index })}>
                    <PartGlyph symbol={part.symbol} scale={2} />
                    <span className="lcars-blueprint__row-name">{part.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="lcars-blueprint__list">
            <h4 className="lcars-blueprint__list-title lcars-blueprint__list-title--module">
              Modules · {plan.used} of {plan.total} slots
            </h4>
            <ul aria-label="Installed modules">
              {modules.length === 0 && <li className="lcars-blueprint__empty">No modules installed</li>}
              {modules.map((part, index) => (
                <li key={`module-${String(index)}`}>
                  <button type="button" className={row({ kind: "module", index }, "module")} {...at({ kind: "module", index })}>
                    <PartGlyph symbol={part.symbol} scale={2} />
                    <span className="lcars-blueprint__row-name">{part.name}</span>
                    <span className="lcars-blueprint__row-note">{slotsWord(spanOf(part))}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
