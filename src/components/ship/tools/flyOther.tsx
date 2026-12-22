import { useCallback, useMemo, useState } from "react";
import type { KnownSystem, Waypoint } from "../../../api/navigationService";
import { useKnownSystemsQuery, useShipTaskReads, useStoredSystemWaypointsQuery } from "../../../hooks/queries";
import { useCountdown } from "../../../hooks/useCountdown";
import { JoinedButtons } from "../../common/JoinedButtons";
import { PillButton } from "../../common/PillButton";
import { QueryState } from "../../common/QueryState";
import { WORK_KINDS, kindOf } from "../../fleet/fleetView";
import { GalaxyCanvas } from "../../map/GalaxyCanvas";
import { typeWords } from "../../system/typeCopy";
import { NO_CONNECTIONS_KNOWN, jumpTargets, leaveOffer, warpTargets, type LeaveWay } from "../leaveSystem";
import type { ShipFacts } from "./facts";
import type { ShipActions } from "../../../hooks/useShipActions";

const KIND_ORDER: readonly string[] = WORK_KINDS.map((k) => k.value);
const NO_WAYPOINTS: readonly Waypoint[] = [];
const WAY_LABEL: Record<LeaveWay, string> = { jump: "Jump", warp: "Warp" };

/** What we store of a system, for the card of a pick: from the known-systems row and the stored waypoints, never a game read. */
function SystemCard({ system, symbol, waypoints, ships }: {
  system: KnownSystem | undefined;
  symbol: string;
  waypoints: { pending: boolean; data: readonly Waypoint[] | undefined };
  ships: number;
}) {
  const markets = waypoints.data?.filter((w) => w.traits.some((t) => t.symbol === "MARKETPLACE")).length;
  const yards = waypoints.data?.filter((w) => w.traits.some((t) => t.symbol === "SHIPYARD")).length;
  return (
    <div className="lcars-place-card" role="status" aria-label={`System ${symbol}`}>
      <p className="lcars-place-card__head">
        <strong>{symbol}</strong>
        <span>{system?.type ? typeWords(system.type) : "star not read yet"}</span>
      </p>
      <ul className="lcars-place-card__tags" aria-label="Tags">
        {system?.charted !== true && <li className="lcars-place-card__tag is-lack">Not charted</li>}
        {markets !== undefined && <li className="lcars-place-card__tag">{`${String(markets)} ${markets === 1 ? "market" : "markets"}`}</li>}
        {yards !== undefined && <li className="lcars-place-card__tag">{`${String(yards)} ${yards === 1 ? "shipyard" : "shipyards"}`}</li>}
        <li className="lcars-place-card__tag">{`${String(ships)} of our ${ships === 1 ? "ship" : "ships"}`}</li>
      </ul>
      <p className="lcars-place-card__know">
        {waypoints.pending ? "Reading the stored waypoints…" : waypoints.data === undefined ? "Waypoints of this system are not stored" : "From what we have stored."}
      </p>
    </div>
  );
}

/**
 * Fly's "Other systems" (meta#399): the known systems and gates on the galaxy map, a click on a system opens its card and
 * the bar under the map says how to leave for it. The rules are `leaveOffer`; this reads (the known-systems list, ONE stored
 * tokenless waypoint read of the picked system, the ships we already hold) and draws. Nothing of the picked system is read
 * from the game, and the one game call is the press of Jump or Warp. "Fly to the gate" sends nothing: it hands the gate to
 * `onGate`, which switches to "This system" with that course.
 */
export function OtherSystems({ facts, actions, onGate }: { facts: ShipFacts; actions: ShipActions; onGate: (gate: string) => void }) {
  const { ship, ships } = facts;
  const { act, blocked } = actions;
  const known = useKnownSystemsQuery();
  const systems = known.data?.data;
  const tasks = useShipTaskReads(ships);
  const kindOfShip = useCallback((symbol: string) => kindOf(tasks.get(symbol)), [tasks]);
  const [picked, setPicked] = useState<string | null>(null);
  const [way, setWay] = useState<LeaveWay | null>(null);
  const [arrive, setArrive] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const cooling = useCountdown(ship.cooldown.expiration) > 0;
  const stored = useStoredSystemWaypointsQuery(picked);
  const storedList = stored.data?.data ?? NO_WAYPOINTS;
  const own = ship.nav.systemSymbol;

  const pick = (symbol: string) => {
    setPicked(symbol);
    setWay(null);
    setArrive(null);
  };
  const clear = () => { setPicked(null); setWay(null); setArrive(null); };

  const system = systems?.find((s) => s.symbol === picked);
  // Arrive at: the chosen waypoint of the picked system, else its gate when that is in the stored list.
  const gateOfPicked = system?.gate ?? null;
  const arriveShown = arrive ?? (gateOfPicked !== null && storedList.some((w) => w.symbol === gateOfPicked) ? gateOfPicked : null);
  const offer = picked === null ? null : leaveOffer(picked, { ship, systems, waypoints: facts.waypointData?.data, blocked, cooling, arrive: arriveShown, way });

  const reachable = useMemo(
    () => new Set([...jumpTargets(ship, systems).map((t) => t.system), ...warpTargets(ship, systems).map((t) => t.system)]),
    [ship, systems],
  );

  const go = () => {
    if (picked === null || offer === null || offer.go.kind === "none" || offer.go.disabled !== null) return;
    if (offer.go.kind === "gate") {
      if (offer.go.gate !== null) onGate(offer.go.gate);
    } else if (offer.go.kind === "jump") {
      if (offer.go.gate !== null) act({ kind: "jump", waypointSymbol: offer.go.gate }, clear);
    } else if (arriveShown !== null) {
      act({ kind: "warp", waypointSymbol: arriveShown }, clear);
    }
  };

  // A picked own system is the card only; a system no way reaches still has its go button, disabled with the reason.
  const goLabel =
    offer === null || picked === own
      ? null
      : offer.go.kind === "none"
        ? "Go"
        : offer.go.kind === "gate"
        ? `Fly to the gate ${offer.go.gate === null ? "" : (offer.go.gate.split("-").at(-1) ?? offer.go.gate)}`.trim()
        : actions.pending === offer.go.kind
          ? offer.go.kind === "jump" ? "Jumping…" : "Warping…"
          : WAY_LABEL[offer.go.kind];
  const goReason = offer === null ? undefined : offer.go.kind === "none" ? offer.go.reason : (offer.go.disabled ?? undefined);

  // The own gate was never read: the way out is the map panel's Re-read gate (meta#351).
  const withReread = (text: string) => offer?.options.jump !== NO_CONNECTIONS_KNOWN ? text : `${text}${text === "" ? "" : ". "}The gate can be re-read from the map's ship panel`;
  const note =
    offer === null || picked === null
      ? "Click a system to see how to get there. Nothing is sent before Jump or Warp."
      : picked === own
        ? "The ship is in this system."
        : offer.go.kind === "none"
          ? withReread(offer.go.reason)
          : offer.go.kind === "gate"
            ? "The ship is not at the gate. This draws the course there and sends nothing."
            : offer.go.kind === "jump" && offer.go.gate === null
              ? "The gate of this system is not stored. It can be re-read from the map's ship panel."
              : offer.go.kind === "warp" && storedList.length === 0 && !stored.isPending
                ? "Waypoints of this system are not stored"
                : withReread("");

  const bar = (
    <div className="lcars-fly__bar">
      <div className="lcars-fly__row">
        {picked === null ? <span className="lcars-fly__note">{note}</span> : <span className="lcars-fly__course">To {picked}</span>}
        {picked !== null && <span className="lcars-fly__note">{note}</span>}
        <PillButton accent="violet" onClick={() => { setListOpen((open) => !open); }}>{listOpen ? "Hide list" : "List of places"}</PillButton>
      </div>
      {/* Two rows that always exist, as the other bar does: a pick never moves the map. */}
      <div className="lcars-fly__row" style={offer === null || picked === own ? { visibility: "hidden" } : undefined}>
        <JoinedButtons
          label="Way"
          accent="blue"
          options={["jump", "warp"] as const}
          value={offer?.way ?? undefined}
          labelOf={(w) => WAY_LABEL[w]}
          disabledOf={(w) => offer?.options[w] ?? undefined}
          onChange={setWay}
        />
        {offer?.way === "warp" && (
          <label className="lcars-fly__arrive">
            Arrive at{" "}
            <select aria-label="Arrive at" value={arriveShown ?? ""} onChange={(e) => { setArrive(e.target.value || null); }}>
              <option value="">Choose a waypoint</option>
              {storedList.map((w) => <option key={w.symbol} value={w.symbol}>{w.symbol}</option>)}
            </select>
          </label>
        )}
        <PillButton accent="violet" onClick={clear}>Cancel</PillButton>
        {goLabel !== null && (
          <PillButton accent="blue" disabled={goReason !== undefined} title={goReason} onClick={go}>{goLabel}</PillButton>
        )}
      </div>
    </div>
  );

  const overlay = listOpen ? (
    <div className="lcars-fly__list" role="dialog" aria-label="List of places">
      <ul className="lcars-ship__helm-list" aria-label="Systems">
        {(systems ?? []).filter((s) => reachable.has(s.symbol)).map((s) => (
          <li key={s.symbol}>
            <button type="button" className="lcars-ship__dest" onClick={() => { pick(s.symbol); setListOpen(false); }}>
              <span className="lcars-ship__dest-name">{s.symbol}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  ) : undefined;

  const shipsHere = (symbol: string) => ships.filter((s) => s.nav.systemSymbol === symbol).length;
  return (
    <QueryState query={known} empty="No systems known yet">
      {(res) =>
        res.data.length === 0 ? (
          <p className="lcars-query-state lcars-query-state--muted">No systems known yet</p>
        ) : (
          <GalaxyCanvas
            systems={res.data}
            ships={ships}
            home={null}
            kindOf={kindOfShip}
            kindOrder={KIND_ORDER}
            onOpen={pick}
            onClear={clear}
            marks={{ own, picked }}
            bar={bar}
            {...(overlay && { overlay })}
            {...(picked !== null && {
              card: {
                symbol: picked,
                children: <SystemCard system={system} symbol={picked} waypoints={{ pending: stored.isPending, data: stored.data?.data }} ships={shipsHere(picked)} />,
              },
            })}
          />
        )
      }
    </QueryState>
  );
}
