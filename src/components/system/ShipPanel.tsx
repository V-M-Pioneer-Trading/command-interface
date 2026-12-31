import type { Ship } from "../../api/agentService";
import type { ShipActions } from "../../hooks/useShipActions";
import type { TaskRead } from "../../hooks/queries";
import { shipHref } from "../../routing/route";
import { bigShipSpriteId } from "../../map/sprites/ships";
import { ShipSprite } from "../common/ShipSprite";
import { nonEmpty } from "../../utils/nonEmpty";
import { shortSymbol } from "../../utils/spaceTraders";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { statusWhere } from "../common/statusWords";
import { PillButton } from "../common/PillButton";
import { kindOf, phaseOf, workKindLabel } from "../fleet/fleetView";
import { pauseWords } from "../fleet/pauseWords";
import { useAutopilotStatusQuery } from "../../hooks/queries";
import { TransitTimer } from "../shipDetail/TransitTimer";
import { ManualControlButton } from "../ship/ManualControlButton";
import { LeaveButtons } from "../ship/LeaveButtons";
import { NegotiateButton } from "../ship/NegotiateButton";
import { PinMark } from "../ship/PinMark";
import type { HelmWaypoint } from "../ship/helmRows";
import type { Course } from "./pick";
import { distanceUnits } from "./distance";
import { Gauge } from "./Gauge";
import "./SystemPanels.css";

const SWITCH = ["DOCKED", "IN_ORBIT"] as const;
const SWITCH_LABEL = { DOCKED: "Docked", IN_ORBIT: "Orbit" } as const;

/**
 * A ship picked: where it is, what it is doing, its fuel and cargo, the Docked / Orbit switch, and, once a waypoint
 * was clicked, the course block. Nothing is sent before "Fly there"; it is `navigate`, preceded by `orbit` for a
 * docked ship, as one action.
 */
export function ShipPanel({
  ship,
  read,
  course,
  waypoints,
  actions,
  onCancel,
  onDeselect,
}: {
  ship: Ship;
  read: TaskRead;
  /** The standing course, or null (none set, or the ship is under way). */
  course: Course | null;
  waypoints: readonly HelmWaypoint[];
  actions: ShipActions;
  onCancel: () => void;
  onDeselect: () => void;
}) {
  const { act, blocked, pending } = actions;
  const system = ship.nav.systemSymbol;
  const status = ship.nav.status;
  const transit = status === "IN_TRANSIT";
  const kind = kindOf(read);
  const switchValue = SWITCH.find((s) => s === status);

  const phase = phaseOf(read);
  const { data: snapshot } = useAutopilotStatusQuery();
  const paused = pauseWords(snapshot, read);
  const there = transit ? ship.nav.route.destination.symbol : ship.nav.waypointSymbol;
  const where = `${statusWhere(status)} ${shortSymbol(there, system)}`;

  const docked = status === "DOCKED";
  const alreadyHere = course?.to === ship.nav.waypointSymbol;

  return (
    <Panel title={ship.symbol} accent="orange" className="lcars-system__detail">
      <div className="lcars-system__head">
        <ShipSprite id={bigShipSpriteId(ship.frame.symbol, ship.symbol, ship)} size={96} />
        <div className="lcars-system__head-text">
          <span className="lcars-system__big">
            {nonEmpty(ship.registration.role) ?? "—"} · {nonEmpty(ship.frame.name) ?? ship.frame.symbol}
          </span>
          <span className={`lcars-system__kind lcars-system__kind--${kind}`}>
            {workKindLabel(kind)}
            {phase ? ` · ${phase}` : ""}
            {paused !== null && ` · ${paused}`}
          </span>
        </div>
      </div>

      <p className="lcars-system__where">
        {where}
        {transit && <TransitTimer nav={ship.nav} />}
      </p>
      {nonEmpty(ship.nav.flightMode) && <p className="lcars-system__line">Flight mode {ship.nav.flightMode}</p>}
      <Gauge label="Fuel" current={ship.fuel.current} capacity={ship.fuel.capacity} />
      <Gauge label="Cargo" current={ship.cargo.units} capacity={ship.cargo.capacity} />

      <div className="lcars-system__buttons">
        <ManualControlButton symbol={ship.symbol} />
        <PinMark symbol={ship.symbol} />
        <LeaveButtons ship={ship} actions={actions} />
        <NegotiateButton ship={ship} actions={actions} />
      </div>

      {!transit && (
        <JoinedButtons
          label="Docked or in orbit"
          accent="blue"
          options={SWITCH}
          value={switchValue}
          disabled={blocked !== null}
          title={blocked ?? undefined}
          labelOf={(s) => SWITCH_LABEL[s]}
          onChange={(next) => { act({ kind: next === "IN_ORBIT" ? "orbit" : "dock" }); }}
        />
      )}

      {course && (
        <section className="lcars-system__course" aria-label="Course">
          <strong>Course to {shortSymbol(course.to, system)}</strong>
          {alreadyHere ? (
            <p className="lcars-system__line">Already here</p>
          ) : (
            <>
              <p className="lcars-system__line">
                {distanceUnits(waypoints, ship.nav.waypointSymbol, course.to) ?? "—"} units
              </p>
              {docked && <p className="lcars-system__line">leaves the dock first</p>}
            </>
          )}
          <div className="lcars-system__buttons">
            {!alreadyHere && (
              <PillButton
                accent="blue"
                disabled={blocked !== null}
                title={blocked ?? undefined}
                onClick={() => { act({ kind: "navigate", waypointSymbol: course.to, orbitFirst: docked }); }}
              >
                {pending === "navigate" ? "Flying…" : "Fly there"}
              </PillButton>
            )}
            <PillButton accent="tan" onClick={onCancel}>Cancel</PillButton>
          </div>
        </section>
      )}

      <div className="lcars-system__spacer" />
      <a className="lcars-system__link" href={shipHref(ship.symbol)}>Ship details ›</a>
      <div className="lcars-system__buttons">
        <PillButton accent="blue" onClick={onDeselect}>Deselect</PillButton>
      </div>
    </Panel>
  );
}
