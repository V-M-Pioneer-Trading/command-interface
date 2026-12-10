import { useMemo, useState } from "react";
import { useSystemWaypointsQuery, useShipsQuery } from "../../hooks/queries";
import { useSelection } from "../../context/SelectionContext";
import { systemHref } from "../../routing/route";
import type { Waypoint } from "../../api/navigationService";
import { Panel } from "../common/Panel";
import { SystemCanvas, type CanvasPick } from "./SystemCanvas";
import { WaypointPopover } from "./WaypointPopover";
import { ShipPopover } from "./ShipPopover";

// Stable identity: `waypointData?.data || []` handed the layout memo a fresh
// array on every render before the query resolved, rebuilding the whole layout
// each time.
const NO_WAYPOINTS: Waypoint[] = [];

/**
 * Overview's map: the canvas for one system with its two popovers. A click on a waypoint or a ship opens its popover
 * (one at a time), a ship click also selects the ship for the detail panel, a click on empty map closes the popover.
 * "Full map ›" opens the System map section for this system. That section does not use this component: it composes
 * `SystemCanvas` with its own right panel.
 */
export function SystemMap({ systemSymbol }: { systemSymbol: string | null }) {
  const { data: waypointData, isLoading } = useSystemWaypointsQuery(systemSymbol);
  const { data: ships } = useShipsQuery();
  const { selectedShipSymbol, setSelectedShipSymbol } = useSelection();
  // One popover at a time: {kind: "waypoint", waypoint} | {kind: "ship", symbol}
  const [detail, setDetail] = useState<
    { kind: "waypoint"; waypoint: Waypoint } | { kind: "ship"; symbol: string } | null
  >(null);

  const waypoints = waypointData?.data ?? NO_WAYPOINTS;
  const shipsInSystem = useMemo(
    () => (ships ?? []).filter((s) => s.nav.systemSymbol === systemSymbol),
    [ships, systemSymbol],
  );

  // Clicking anything on the map both opens its popover and pans it to centre (the canvas pans),
  // so the popover always describes something you can see.
  const onPick = (pick: CanvasPick | null) => {
    if (pick === null) {
      setDetail(null);
    } else if (pick.kind === "waypoint") {
      const waypoint = waypoints.find((w) => w.symbol === pick.symbol);
      if (waypoint) setDetail({ kind: "waypoint", waypoint });
    } else {
      setSelectedShipSymbol(pick.symbol);
      setDetail({ kind: "ship", symbol: pick.symbol });
    }
  };

  // Re-read from the live ships list rather than snapshotting on click, so the
  // popover's fuel/cargo/ETA stay current as the poll refreshes underneath it.
  const detailShip = detail?.kind === "ship" ? shipsInSystem.find((s) => s.symbol === detail.symbol) : null;

  return (
    <Panel
      title={systemSymbol ? `System Map — ${systemSymbol}` : "System Map"}
      accent="blue"
      className="lcars-system-map"
    >
      <SystemCanvas
        waypoints={waypoints}
        ships={shipsInSystem}
        marks={{
          ship: selectedShipSymbol,
          waypoint: detail?.kind === "waypoint" ? detail.waypoint.symbol : null,
          destination: null,
        }}
        onPick={onPick}
        overlay={
          <>
            {isLoading && <div className="lcars-system-map__loading">Loading system...</div>}
            {systemSymbol && (
              <a className="lcars-system-map__full" href={systemHref(systemSymbol)}>
                Full map ›
              </a>
            )}
            {detail?.kind === "waypoint" && (
              <WaypointPopover waypoint={detail.waypoint} onClose={() => { setDetail(null); }} />
            )}
            {detailShip && <ShipPopover ship={detailShip} onClose={() => { setDetail(null); }} />}
          </>
        }
      />
    </Panel>
  );
}
