import { useMemo, useState } from "react";
import type { Ship } from "../../api/agentService";
import { blueprint, type BlueprintPart } from "./blueprint";

/** What a click on a cell shows: a part, or the fact that the cell is free. */
type Picked = { name: string; text: string } | null;

const FREE_SLOT: Picked = { name: "Free slot", text: "A module slot with nothing installed." };
const FREE_POINT: Picked = { name: "Free mounting point", text: "A mounting point with nothing installed." };
const asPicked = (p: BlueprintPart): Picked => ({ name: p.name, text: p.description });

/** The Systems tab: the ship's blueprint, read only (installing and removing parts waits for meta#196). */
export function SystemsTab({ ship }: { ship: Ship }) {
  const plan = useMemo(() => blueprint(ship), [ship]);
  const [chosen, setChosen] = useState<{ key: string; picked: Picked } | null>(null);
  const pick = (key: string, picked: Picked) => { setChosen({ key, picked }); };
  const cls = (key: string, base: string, extra = "") =>
    `lcars-blueprint__cell ${base}${extra}${chosen?.key === key ? " is-chosen" : ""}`;

  return (
    <div className="lcars-blueprint">
      <p className="lcars-blueprint__head">
        Module slots <strong>{plan.used}/{plan.total}</strong> · mounting points <strong>{plan.mounts.filter(Boolean).length}/{plan.mounts.length}</strong>
      </p>
      <div className="lcars-blueprint__hull">
        <ul className="lcars-blueprint__mounts" aria-label="Mounting points">
          {plan.mounts.map((mount, i) => {
            const key = `mount-${String(i)}`;
            return (
              <li key={key}>
                <button
                  type="button"
                  className={cls(key, mount ? "lcars-blueprint__cell--mount" : "lcars-blueprint__cell--free")}
                  aria-pressed={chosen?.key === key}
                  onClick={() => { pick(key, mount ? asPicked(mount) : FREE_POINT); }}
                >
                  {mount ? mount.name : "Free"}
                </button>
              </li>
            );
          })}
        </ul>
        <ul
          className="lcars-blueprint__slots"
          aria-label="Module slots"
          style={{ gridTemplateColumns: `repeat(${String(Math.max(plan.total, 1))}, minmax(0, 1fr))` }}
        >
          {plan.cells.map((cell, i) => {
            const key = `cell-${String(i)}`;
            return (
              <li key={key} style={{ gridColumn: `span ${String(cell.kind === "module" ? cell.span : 1)}` }}>
                <button
                  type="button"
                  className={cls(key, cell.kind === "module" ? "lcars-blueprint__cell--module" : "lcars-blueprint__cell--free")}
                  aria-pressed={chosen?.key === key}
                  onClick={() => { pick(key, cell.kind === "module" ? asPicked(cell.part) : FREE_SLOT); }}
                >
                  {cell.kind === "module" ? cell.part.name : "Free"}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="lcars-blueprint__core">
          <button
            type="button"
            className={cls("reactor", "lcars-blueprint__cell--reactor")}
            aria-pressed={chosen?.key === "reactor"}
            onClick={() => { pick("reactor", asPicked(plan.reactor)); }}
          >
            Reactor · {plan.reactor.name}
          </button>
          <button
            type="button"
            className={cls("engine", "lcars-blueprint__cell--engine")}
            aria-pressed={chosen?.key === "engine"}
            onClick={() => { pick("engine", asPicked(plan.engine)); }}
          >
            Engine · {plan.engine.name}
          </button>
        </div>
      </div>
      <div className="lcars-blueprint__detail" aria-live="polite">
        {chosen?.picked ? (
          <>
            <h3 className="lcars-blueprint__name">{chosen.picked.name}</h3>
            <p>{chosen.picked.text}</p>
          </>
        ) : (
          <p className="lcars-ship__hint">Click a part to see what it is.</p>
        )}
      </div>
    </div>
  );
}
