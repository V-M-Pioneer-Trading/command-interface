import type { Ship } from "../../api/agentService";
import type { ShipActions } from "../../hooks/useShipActions";
import type { ShipTool } from "../../routing/route";
import { Panel } from "../common/Panel";
import { PillButton } from "../common/PillButton";
import { statusWhere } from "../common/statusWords";
import { ShipTaskPanel } from "./ShipTaskPanel";
import { toolList } from "./tools";
import type { ShipFacts } from "./tools/facts";
import type { Work } from "./tools/useWork";

/** "Docked at A1", "In orbit of A1", "Under way to B6": the ship's state as one sentence. */
function stateWords(ship: Ship): string {
  const where = ship.nav.waypointSymbol;
  switch (ship.nav.status) {
    case "DOCKED":
      return `Docked at ${where}`;
    case "IN_ORBIT":
      return `In orbit of ${where}`;
    default:
      return `${statusWhere("IN_TRANSIT")} ${where}`;
  }
}

/**
 * The right panel, always there: the ship's state with the one switch that applies, fuel with Refuel, the hold, then the
 * tool rows (a row chooses what the middle shows, carries its tool's state as a subtitle and is dim with its reason when
 * the tool cannot act), and the ship's autopilot task (read only).
 */
export function ShipRight({
  facts,
  actions,
  work,
  tool,
  onTool,
}: {
  facts: ShipFacts;
  actions: ShipActions;
  work: Work;
  tool: ShipTool;
  onTool: (tool: ShipTool) => void;
}) {
  const { ship } = facts;
  const { act, blocked } = actions;
  const status = ship.nav.status;
  const noFuelTank = ship.fuel.capacity === 0;

  return (
    <div className="lcars-ship__right">
      <Panel title="State" accent="blue" className="lcars-ship__state-panel">
        <p className="lcars-ship__state">{stateWords(ship)}</p>
        {status !== "IN_TRANSIT" && (
          <PillButton
            accent="blue"
            disabled={blocked !== null}
            title={blocked ?? undefined}
            onClick={() => { act({ kind: status === "DOCKED" ? "orbit" : "dock" }); }}
          >
            {status === "DOCKED" ? "Go to orbit" : "Dock"}
          </PillButton>
        )}
        <div className="lcars-ship__gauge-line">
          <span>Fuel {ship.fuel.current}/{ship.fuel.capacity}</span>
          {status === "DOCKED" && (
            <PillButton
              accent="orange"
              disabled={blocked !== null || noFuelTank}
              title={blocked ?? (noFuelTank ? "This ship has no fuel tank" : undefined)}
              onClick={() => { act({ kind: "refuel" }); }}
            >
              Refuel
            </PillButton>
          )}
        </div>
        <div className="lcars-ship__gauge-line">
          <span>Hold {ship.cargo.units}/{ship.cargo.capacity}</span>
        </div>
      </Panel>
      <ul className="lcars-ship__tools" aria-label="Ship tools">
        {toolList.map((t) => {
          const row = t.row(facts, work);
          return (
            <li key={t.tool}>
              <button
                type="button"
                className={`lcars-ship__tool${t.tool === tool ? " is-chosen" : ""}${row.dim === undefined ? "" : " is-dim"}`}
                aria-pressed={t.tool === tool}
                disabled={row.dim !== undefined}
                title={row.dim}
                onClick={() => { onTool(t.tool); }}
              >
                <span className="lcars-ship__tool-name">{t.label}</span>
                <span className="lcars-ship__tool-sub">{row.subtitle}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <ShipTaskPanel ship={ship} />
    </div>
  );
}
