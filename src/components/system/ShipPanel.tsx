import type { Ship } from "../../api/agentService";
import type { ShipActions } from "../../hooks/useShipActions";
import type { TaskRead } from "../../hooks/queries";
import { shipHref } from "../../routing/route";
import { bigShipSpriteId } from "../../map/sprites/ships";
import { SpriteIcon } from "../common/SpriteIcon";
import { nonEmpty } from "../../utils/nonEmpty";
import { Panel } from "../common/Panel";
import { kindOf, phaseOf, workKindLabel } from "../fleet/fleetView";
import { pauseWords } from "../fleet/pauseWords";
import { RoutineLine } from "../routine/RoutineLine";
import { useRoutineView } from "../routine/useRoutine";
import { useAutopilotStatusQuery, useStoredMarketsQuery } from "../../hooks/queries";
import { ManualControlButton } from "../ship/ManualControlButton";
import { LeaveButtons } from "../ship/LeaveButtons";
import { NegotiateButton } from "../ship/NegotiateButton";
import { PinMark } from "../ship/PinMark";
import type { HelmWaypoint } from "../ship/helmRows";
import type { Course } from "./pick";
import { CourseCard } from "./CourseCard";
import { Gauge } from "./Gauge";
import { ShipState } from "./ShipState";
import "./SystemPanels.css";

/**
 * A ship picked: its head (the name opens the ship, ✕ deselects), its state with the one switch that applies and, docked,
 * Refuel; fuel and cargo; and, once a waypoint was clicked, the course card. Nothing is sent before a button.
 * One read of its own: the stored market of a docked ship's waypoint, for the price of Refuel (never a game call).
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
  const status = ship.nav.status;
  const kind = kindOf(read);

  const phase = phaseOf(read);
  const { data: snapshot } = useAutopilotStatusQuery();
  const paused = pauseWords(snapshot, read);
  const view = useRoutineView(read);
  const steps = view?.type === "steps" ? view : null;

  const hasMarket = waypoints.find((w) => w.symbol === ship.nav.waypointSymbol)?.traits.some((t) => t.symbol === "MARKETPLACE") === true;
  // The same read and cache key as the Market tool's. Not enabled, it only shows what something else already read.
  const [stored] = useStoredMarketsQuery([ship.nav.waypointSymbol], { enabled: status === "DOCKED" && hasMarket });
  const market = stored?.data;

  return (
    <Panel accent="orange" className="lcars-system__detail">
      <div className="lcars-system__head">
        <SpriteIcon id={bigShipSpriteId(ship.frame.symbol, ship.symbol, ship)} size={96} />
        <div className="lcars-system__head-text">
          <h2 className="lcars-system__name">
            <a href={shipHref(ship.symbol)}>
              {ship.symbol}
              <span aria-hidden="true"> ›</span>
            </a>
          </h2>
          <span className="lcars-system__big">
            {nonEmpty(ship.registration.role) ?? "—"} · {nonEmpty(ship.frame.name) ?? ship.frame.symbol}
          </span>
          <span className={`lcars-system__kind lcars-system__kind--${kind}`}>
            {workKindLabel(kind)}
            {steps === null && phase ? ` · ${phase}` : ""}
            {steps === null && paused !== null && ` · ${paused}`}
          </span>
        </div>
        <button type="button" className="lcars-system__close" aria-label="Deselect" title="Deselect" onClick={onDeselect}>
          ✕
        </button>
      </div>

      {steps && <RoutineLine view={steps} ship={ship} pause={paused} />}
      {view?.type === "note" && <p className="lcars-system__line">{view.text}</p>}

      <ShipState
        ship={ship}
        actions={actions}
        market={market}
        marketAnswered={stored?.isSuccess === true || stored?.isError === true}
        hasMarket={hasMarket}
      />
      {!course && nonEmpty(ship.nav.flightMode) && <p className="lcars-system__line">Flight mode {ship.nav.flightMode}</p>}
      <Gauge label="Fuel" current={ship.fuel.current} capacity={ship.fuel.capacity} />
      <Gauge label="Cargo" current={ship.cargo.units} capacity={ship.cargo.capacity} />

      <div className="lcars-system__buttons">
        <ManualControlButton symbol={ship.symbol} />
        <PinMark symbol={ship.symbol} />
        <LeaveButtons ship={ship} actions={actions} />
        <NegotiateButton ship={ship} actions={actions} />
      </div>

      {course && (
        <CourseCard
          key={`${ship.symbol} ${course.from} ${course.to}`}
          ship={ship}
          course={course}
          waypoints={waypoints}
          market={market}
          actions={actions}
          onCancel={onCancel}
        />
      )}
    </Panel>
  );
}
