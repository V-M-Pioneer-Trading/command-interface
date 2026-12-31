import { useMemo, useState } from "react";
import { FLIGHT_MODES, type FlightMode } from "../../../api/fleetService";
import { JoinedButtons } from "../../common/JoinedButtons";
import { PillButton } from "../../common/PillButton";
import { QueryState } from "../../common/QueryState";
import { statusWhere } from "../../common/statusWords";
import { PlaceCard } from "../../map/PlaceCard";
import { SystemCanvas, type CanvasPick } from "../../map/SystemCanvas";
import { shortSymbol } from "../../../utils/spaceTraders";
import { DestinationList } from "../DestinationList";
import { helmRows, typeCounts, type HelmRow } from "../helmRows";
import type { ShipFacts } from "./facts";
import { OtherSystems } from "./flyOther";
import type { ToolProps, ToolRow } from "./types";

const ALL = "ALL";
type Scope = "this" | "other";
const SCOPE_LABEL: Record<Scope, string> = { this: "This system", other: "Other systems" };
const titleCase = (word: string) => word.charAt(0) + word.slice(1).toLowerCase();

/** Whole units from the ship's waypoint to `symbol`, from the raw x/y (never layout positions); null when either is not in the list. */
function distanceTo(facts: ShipFacts, symbol: string): number | null {
  const waypoints = facts.waypointData?.data ?? [];
  return helmRows(waypoints, facts.ship.nav.waypointSymbol, facts.ship.nav.status !== "IN_TRANSIT").find((r) => r.symbol === symbol)?.distance ?? null;
}

/** Fly row: never dim (the course can be read in every state). Says the drawn course, "not sent yet", while one is picked. */
// eslint-disable-next-line react-refresh/only-export-components -- the tool seam: a tool's pure `row` sits beside its `Middle`, and only dev hot reload cares
export function row(facts: ShipFacts): ToolRow {
  const { ship, destination } = facts;
  if (ship.nav.status === "IN_TRANSIT") return { subtitle: `${statusWhere("IN_TRANSIT")} ${ship.nav.waypointSymbol}` };
  if (destination !== null) {
    const units = distanceTo(facts, destination);
    return { subtitle: `To ${shortSymbol(destination, ship.nav.systemSymbol)}${units === null ? "" : ` · ${String(units)} units`} · not sent yet` };
  }
  return { subtitle: `At ${ship.nav.waypointSymbol} · ${ship.nav.flightMode.toLowerCase()}` };
}

/**
 * The system map as the destination picker. A click on a place sets the course (drawn, nothing sent) and opens its card;
 * the bar under the map says where, picks the flight mode and sends with "Fly there": orbit if docked, the mode only if
 * it is not the ship's own, then navigate.
 */
export function Middle({ facts, actions, course }: ToolProps) {
  const { ship } = facts;
  const { destination, setDestination } = course;
  const [cardAt, setCardAt] = useState<string | null>(null);
  const [mode, setMode] = useState<FlightMode | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [scope, setScope] = useState<Scope>("this");
  const [filter, setFilter] = useState<string>(ALL);
  const { act, blocked } = actions;
  const status = ship.nav.status;
  const underWay = status === "IN_TRANSIT";
  const waypoints = facts.waypointData?.data;
  const rows = useMemo(() => helmRows(waypoints ?? [], ship.nav.waypointSymbol, !underWay), [waypoints, ship.nav.waypointSymbol, underWay]);
  const types = useMemo(() => typeCounts(rows), [rows]);
  const shownFilter = types.some((t) => t.type === filter) ? filter : ALL;
  const shown = shownFilter === ALL ? rows : rows.filter((r) => r.type === shownFilter);

  // The ship's own place: a pick of it, or of the ship, only opens its card.
  const own = ship.nav.waypointSymbol;
  const pickPlace = (symbol: string) => {
    setCardAt(symbol);
    if (!underWay && symbol !== own) setDestination(symbol);
  };
  const onPick = (pick: CanvasPick | null) => {
    if (pick === null) setCardAt(null);
    else if (pick.kind === "ship") setCardAt(own);
    else pickPlace(pick.symbol);
  };

  const shownMode = mode ?? FLIGHT_MODES.find((m) => m === ship.nav.flightMode) ?? "CRUISE";
  const chosen = underWay ? undefined : rows.find((r) => r.symbol === destination && !r.here);
  const cardWaypoint = cardAt === null ? undefined : waypoints?.find((w) => w.symbol === cardAt);
  const cardRow: HelmRow | undefined = cardAt === null ? undefined : rows.find((r) => r.symbol === cardAt);
  const prefix = `${ship.nav.systemSymbol}-`;

  const fly = () => {
    if (!chosen) return;
    const picked = mode !== null && mode !== ship.nav.flightMode ? { flightMode: mode } : {};
    act({ kind: "navigate", waypointSymbol: chosen.symbol, orbitFirst: status === "DOCKED", ...picked }, () => { setDestination(null); setMode(null); });
  };

  // Two rows that always exist: the bar keeps one height with or without a picked course, so a pick never moves the map.
  const sendable = !underWay && chosen !== undefined;
  const bar = (
    <div className="lcars-fly__bar">
      <div className="lcars-fly__row">
        {underWay ? (
          <span className="lcars-fly__course">{statusWhere("IN_TRANSIT")} {ship.nav.waypointSymbol}</span>
        ) : chosen ? (
          <span className="lcars-fly__course">
            To {shortSymbol(chosen.symbol, ship.nav.systemSymbol)}
            {chosen.distance === null ? "" : ` · ${String(chosen.distance)} units`}
          </span>
        ) : (
          <span className="lcars-fly__note">Click a place to set course. Nothing is sent before Fly there.</span>
        )}
        <span className="lcars-fly__note">{!underWay && chosen && status === "DOCKED" ? "Leaves the dock first" : ""}</span>
        <PillButton accent="violet" onClick={() => { setListOpen((open) => !open); }}>{listOpen ? "Hide list" : "List of places"}</PillButton>
      </div>
      {/* Without a course the same controls stay laid out, hidden (not focusable, not in the tree), so the wrap and the height are the same. */}
      <div className="lcars-fly__row" style={sendable ? undefined : { visibility: "hidden" }}>
        <JoinedButtons
          label="Flight mode"
          accent="blue"
          options={FLIGHT_MODES}
          value={shownMode}
          disabled={blocked !== null}
          title={blocked ?? undefined}
          labelOf={titleCase}
          onChange={setMode}
        />
        <PillButton accent="violet" onClick={() => { setDestination(null); setMode(null); }}>Cancel</PillButton>
        <PillButton accent="blue" disabled={blocked !== null} title={blocked ?? undefined} onClick={fly}>
          {actions.pending === "navigate" ? "Flying…" : "Fly there"}
        </PillButton>
      </div>
    </div>
  );

  const overlay = listOpen ? (
    <div className="lcars-fly__list" role="dialog" aria-label="List of places">
      <JoinedButtons
        label="Waypoint type"
        accent="blue"
        loose
        reclickable
        options={[ALL, ...types.map((t) => t.type)]}
        value={shownFilter}
        onChange={setFilter}
        labelOf={(t) => (t === ALL ? `All ${String(rows.length)}` : `${t.replaceAll("_", " ")} ${String(types.find((x) => x.type === t)?.count ?? 0)}`)}
      />
      <DestinationList
        rows={shown}
        marks={facts.construction.marks}
        prefix={prefix}
        chosen={chosen?.symbol ?? null}
        onChoose={(symbol) => { pickPlace(symbol); setListOpen(false); }}
      />
    </div>
  ) : undefined;

  // "Fly to the gate" of the Other systems bar: back to this system with the gate as the course and its card open. Sends nothing.
  const toGate = (gate: string) => {
    setScope("this");
    setListOpen(false);
    pickPlace(gate);
  };

  return (
    <div className="lcars-fly">
      <div className="lcars-fly__scope">
        <JoinedButtons label="Map" accent="blue" options={["this", "other"] as const} value={scope} labelOf={(s) => SCOPE_LABEL[s]} onChange={setScope} />
      </div>
      {scope === "other" ? (
        <OtherSystems facts={facts} actions={actions} onGate={toGate} />
      ) : (
        <QueryState query={facts.waypointsQuery} empty="No waypoints">
          {() => (
            <SystemCanvas
              starType={facts.systemType}
              waypoints={facts.construction.waypoints}
              construction={facts.construction.marks}
              ships={[ship]}
              marks={{ ship: ship.symbol, waypoint: chosen?.symbol ?? null, destination: chosen?.symbol ?? null }}
              onPick={onPick}
              bar={bar}
              {...(overlay && { overlay })}
              {...(cardWaypoint && cardRow && { card: { symbol: cardWaypoint.symbol, children: <PlaceCard waypoint={cardWaypoint} distance={underWay ? undefined : cardRow.distance} here={cardRow.here} /> } })}
            />
          )}
        </QueryState>
      )}
    </div>
  );
}
