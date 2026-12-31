import { useCallback, type ReactNode } from "react";
import type { Ship } from "../../api/agentService";
import type { KnownSystemsResponse } from "../../api/navigationService";
import type { TaskRead } from "../../hooks/queries";
import { nonEmpty } from "../../utils/nonEmpty";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import { WORK_KINDS, kindOf } from "../fleet/fleetView";
import { isPlaced } from "../../map/galaxyLayout";
import { GalaxyCanvas } from "../map/GalaxyCanvas";
import { dataOnly } from "../ship/dataOnly";
import type { Hit } from "../system/pick";
import { MapBody } from "./MapBody";
import { SidePanel, type Tab } from "./SidePanel";
import type { Pickable } from "./pickTargets";
import { systemRows } from "./systemRows";

const KIND_ORDER: readonly string[] = WORK_KINDS.map((k) => k.value);
const NO_SHIPS: readonly Ship[] = [];

/**
 * The galaxy level: the known systems on `GalaxyCanvas` (the ships layer from the ships already loaded and the one
 * all-ships task read, no request of its own) and the right panel with Activity, Problems and Systems. The systems read
 * is the section's; its no-data answers are here: Loading…, its error in the map cell and in the Systems tab (a list
 * already on screen stays through a failed refetch), "No systems known yet". A click on a charted point or a row of
 * Systems opens that system (`onOpen`, which sets the route), a row of Activity or Problems opens the system of its ship
 * or waypoint through the same `onPick` (`pickable` says which can).
 */
export function GalaxyScreen({
  systems,
  ships,
  tasks,
  home,
  shown,
  tab,
  onTab,
  panelHidden,
  pickable,
  onOpen,
  onPick,
}: {
  systems: QueryStateSource<KnownSystemsResponse>;
  ships: readonly Ship[] | undefined;
  tasks: ReadonlyMap<string, TaskRead>;
  home: string | null;
  shown: string | null;
  tab: Tab;
  onTab: (tab: Tab) => void;
  panelHidden: boolean;
  pickable: Pickable;
  onOpen: (symbol: string) => void;
  onPick: (hit: Hit) => void;
}) {
  const answer = dataOnly(systems);
  const list = answer.data?.data;
  const kindOfShip = useCallback((symbol: string) => kindOf(tasks.get(symbol)), [tasks]);
  const rows = systemRows(list ?? [], ships, home);

  let note: ReactNode = null;
  if (list === undefined) note = answer.isLoading ? "Loading…" : (nonEmpty(answer.error?.message) ?? "Request failed");

  const map = (
    <QueryState query={answer}>
      {(res) =>
        res.data.length === 0 ? (
          <p className="lcars-query-state lcars-query-state--muted">No systems known yet</p>
        ) : (
          <GalaxyCanvas
            systems={res.data}
            ships={ships ?? NO_SHIPS}
            home={home}
            shown={shown}
            kindOf={kindOfShip}
            kindOrder={KIND_ORDER}
            onOpen={onOpen}
            overlay={<GalaxyNotes unplaced={res.data.filter((s) => !isPlaced(s)).length} />}
          />
        )
      }
    </QueryState>
  );

  return (
    <MapBody
      panelHidden={panelHidden}
      map={map}
      aside={
        <SidePanel
          tab={tab}
          onTab={onTab}
          systemSymbol={null}
          lists={{ kind: "galaxy", rows, note, onOpen }}
          pickable={pickable}
          onPick={onPick}
        />
      }
    />
  );
}

/** What the galaxy says over its corner: how many known systems have no point yet (they are on the Systems tab). */
function GalaxyNotes({ unplaced }: { unplaced: number }) {
  return (
    <>
      <span className="lcars-overview__hint">Click a system to open it</span>
      {unplaced > 0 && (
        <span className="lcars-overview__ships-note lcars-overview__ships-note--info">
          {unplaced} system{unplaced === 1 ? "" : "s"} not placed yet: position not read (see Systems)
        </span>
      )}
    </>
  );
}
