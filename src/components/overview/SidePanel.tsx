import type { ReactNode } from "react";
import type { Ship } from "../../api/agentService";
import type { TaskRead } from "../../hooks/queries";
import { useAutopilotFacts } from "../autopilot/useAutopilotFacts";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import type { QueryStateSource } from "../common/QueryState";
import type { HelmRow } from "../ship/helmRows";
import { ShipsList, WaypointsList } from "../system/ListPanel";
import type { Hit } from "../system/pick";
import { listedWaypoints } from "../system/typeCopy";
import { ActivityTab } from "./ActivityTab";
import { ProblemsTab } from "./ProblemsTab";
import type { Pickable } from "./pickTargets";
import { SystemsList } from "./SystemsList";
import type { SystemRow } from "./systemRows";

export type Tab = "activity" | "problems" | "ships" | "waypoints" | "systems";
const SYSTEM_TABS: readonly Tab[] = ["activity", "problems", "ships", "waypoints"];
const GALAXY_TABS: readonly Tab[] = ["activity", "problems", "systems"];

/**
 * What the Ships and Waypoints tabs list (the shown system's ships and waypoints), or one line that says why there is
 * nothing yet; on the galaxy level the tabs are Activity, Problems and Systems, and the Systems tab lists `rows`
 * (or `note`, why there are none yet) and opens one with `onOpen`.
 */
export type Lists =
  | { kind: "ready"; ships: QueryStateSource<readonly Ship[]>; tasks: ReadonlyMap<string, TaskRead>; rows: readonly HelmRow[]; marks: ReadonlyMap<string, string> }
  | { kind: "note"; note: ReactNode }
  | { kind: "galaxy"; rows: readonly SystemRow[]; note: ReactNode; onOpen: (symbol: string) => void };

/**
 * The right panel with nothing picked: four tabs (on the galaxy level three: Activity, Problems, Systems), Activity first. A row of any tab picks its ship or waypoint on the
 * map through `onPick` (the section's `nextPick`), so a row of Activity or Problems acts as a row of Ships or Waypoints.
 * Only the chosen tab mounts, so a tab's reads run only while it shows.
 */
export function SidePanel({
  tab,
  onTab,
  systemSymbol,
  lists,
  pickable,
  onPick,
}: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  systemSymbol: string | null;
  lists: Lists;
  pickable: Pickable;
  onPick: (hit: Hit) => void;
}) {
  // The same count as the strip and the autopilot menu; "—" until the digest answered.
  const { openProblems } = useAutopilotFacts();
  const shipCount = lists.kind === "ready" ? lists.ships.data?.length : undefined;
  const waypointCount = lists.kind === "ready" ? listedWaypoints(lists.rows).length : undefined;
  const labels: Record<Tab, string> = {
    systems: lists.kind === "galaxy" && lists.note === null ? `Systems ${String(lists.rows.length)}` : "Systems",
    activity: "Activity",
    problems: `Problems · ${openProblems}`,
    ships: shipCount === undefined ? "Ships" : `Ships ${String(shipCount)}`,
    waypoints: waypointCount === undefined ? "Waypoints" : `Waypoints ${String(waypointCount)}`,
  };
  const title =
    tab === "activity" ? "Activity" : tab === "problems" ? "Open problems" : tab === "systems" ? "Systems" : (systemSymbol ?? labels[tab]);

  let body: ReactNode;
  if (tab === "activity") body = <ActivityTab pickable={pickable} onPick={onPick} />;
  else if (tab === "problems") body = <ProblemsTab pickable={pickable} onPick={onPick} />;
  else if (lists.kind === "galaxy") {
    body = lists.note !== null ? <p className="lcars-query-state lcars-query-state--muted">{lists.note}</p> : <SystemsList rows={lists.rows} onOpen={lists.onOpen} />;
  } else if (lists.kind === "note") body = <p className="lcars-query-state lcars-query-state--muted">{lists.note}</p>;
  else if (tab === "ships" && systemSymbol !== null) {
    body = (
      <ShipsList
        systemSymbol={systemSymbol}
        ships={lists.ships}
        tasks={lists.tasks}
        onPickShip={(symbol) => { onPick({ kind: "ship", symbol }); }}
      />
    );
  } else if (systemSymbol !== null) {
    body = (
      <WaypointsList
        systemSymbol={systemSymbol}
        rows={lists.rows}
        marks={lists.marks}
        onPickWaypoint={(symbol) => { onPick({ kind: "waypoint", symbol }); }}
      />
    );
  }

  return (
    <>
      <JoinedButtons label="Overview" accent="tan" options={lists.kind === "galaxy" ? GALAXY_TABS : SYSTEM_TABS} value={tab} onChange={onTab} labelOf={(t) => labels[t]} />
      <Panel
        title={title}
        accent={tab === "problems" ? "lavender" : "orange"}
        className={`lcars-overview__panel${tab === "ships" || tab === "waypoints" || tab === "systems" ? " lcars-system__list" : ""}`}
      >
        {body}
      </Panel>
    </>
  );
}
