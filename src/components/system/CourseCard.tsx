import { useId, useState } from "react";
import type { Ship } from "../../api/agentService";
import type { FlightMode } from "../../api/fleetService";
import type { Market } from "../../api/navigationService";
import type { ShipActions } from "../../hooks/useShipActions";
import { nonEmpty } from "../../utils/nonEmpty";
import { shortSymbol } from "../../utils/spaceTraders";
import { PillButton } from "../common/PillButton";
import { flightOptions, flyAction, startingMode } from "../ship/flightModes";
import { helmRows, type HelmWaypoint } from "../ship/helmRows";
import { courseAdvice, modeWord } from "./courseAdvice";
import type { Course } from "./pick";

const NO_REACH = "No flight mode reaches with the fuel aboard";

/**
 * The course of a picked ship: the four flight modes with the fuel each takes, the fuel left after the chosen one, and
 * "Fly there". Nothing is sent before that press; it sends what the Ship screen's Fly tool sends (`flyAction`).
 * `market` is the stored market of the ship's waypoint when something read it: nothing is read for this card.
 * Mount it with a `key` per course, so a new course starts on its own mode.
 */
export function CourseCard({
  ship,
  course,
  waypoints,
  market,
  actions,
  onCancel,
}: {
  ship: Ship;
  course: Course;
  waypoints: readonly HelmWaypoint[];
  market: Market | undefined;
  actions: ShipActions;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<FlightMode | null>(null);
  const group = useId();
  const { act, blocked, pending } = actions;
  const system = ship.nav.systemSymbol;
  const from = ship.nav.waypointSymbol;
  const own = ship.nav.flightMode;
  const to = shortSymbol(course.to, system);

  if (course.to === from) {
    return (
      <section className="lcars-system__course" aria-label="Course">
        <strong>Course to {to}</strong>
        <p className="lcars-system__line">Already here</p>
        <div className="lcars-system__buttons">
          <PillButton accent="tan" onClick={onCancel}>Cancel</PillButton>
        </div>
      </section>
    );
  }

  const rows = helmRows(waypoints, from, false);
  const distance = rows.find((r) => r.symbol === course.to)?.distance ?? null;
  const options = flightOptions(distance, ship.fuel);
  const start = startingMode(own, options);
  // A mode picked earlier holds only while it still reaches.
  const chosen = picked !== null && options.some((o) => o.mode === picked && (o.short ?? 0) === 0) ? picked : start;
  const fuel = options.find((o) => o.mode === chosen)?.fuel ?? null;
  const nothing = start === null;

  const nearest = rows
    .filter((r) => r.market && r.symbol !== from && r.distance !== null)
    .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
  const advice = courseAdvice({
    to,
    own,
    options,
    start,
    tank: ship.fuel,
    places: {
      here: shortSymbol(from, system),
      docked: ship.nav.status === "DOCKED",
      hasMarket: rows.find((r) => r.symbol === from)?.market === true,
      sells:
        market === undefined
          ? undefined
          : [market.exchange, market.exports, market.imports, market.tradeGoods].some((list) => list?.some((g) => g.symbol === "FUEL")),
      nearest: nearest?.distance == null ? null : { symbol: shortSymbol(nearest.symbol, system), distance: nearest.distance },
    },
  });
  const reason = blocked ?? (nothing ? NO_REACH : undefined);

  return (
    <section className="lcars-system__course" aria-label="Course">
      <div className="lcars-system__course-head">
        <strong>Course to {to}</strong>
        <span className="lcars-system__line">{distance ?? "—"} units</span>
      </div>
      {ship.nav.status === "DOCKED" && <p className="lcars-system__line">leaves the dock first</p>}
      <fieldset className="lcars-system__modes">
        <legend>Flight mode · fuel the trip takes</legend>
        {options.map((o) => {
          const short = o.short ?? 0;
          return (
            <label key={o.mode} className={`lcars-system__mode${o.mode === chosen ? " is-chosen" : ""}${short > 0 ? " is-short" : ""}`}>
              <input type="radio" name={group} value={o.mode} checked={o.mode === chosen} disabled={short > 0} onChange={() => { setPicked(o.mode); }} />
              <span className="lcars-system__mode-name">{modeWord(o.mode)}</span>
              <span>{o.fuel ?? "—"} fuel</span>
              <span className="lcars-system__mode-reach">{o.short === null ? "" : short > 0 ? `${String(short)} short` : "reaches"}</span>
              {o.mode === own && <span className="lcars-system__mode-own">own</span>}
            </label>
          );
        })}
      </fieldset>
      <p className="lcars-system__after">
        <span>Fuel after</span>
        <strong>{fuel === null || ship.fuel.capacity === 0 ? "—" : `${String(ship.fuel.current - fuel)} of ${String(ship.fuel.capacity)}`}</strong>
      </p>
      {nonEmpty(advice) && <p className="lcars-system__advice">{advice}</p>}
      <div className="lcars-system__buttons">
        <PillButton
          accent="blue"
          disabled={reason !== undefined}
          title={reason}
          onClick={() => { act(flyAction(ship.nav, course.to, chosen)); }}
        >
          {pending === "navigate" ? "Flying…" : "Fly there"}
        </PillButton>
        <PillButton accent="tan" onClick={onCancel}>Cancel</PillButton>
      </div>
    </section>
  );
}
