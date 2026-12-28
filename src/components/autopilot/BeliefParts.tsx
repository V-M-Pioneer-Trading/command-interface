import type { CalibratedModel, Knob } from "../../api/automationService";
import { formatNumber } from "../../utils/formatNumber";
import { withUnit, type ModelRead } from "./beliefs";
import { HALF_LIFE_KNOB, type Belief } from "./knobCatalogue";
import "./BeliefParts.css";

const SOURCE = { measured: "measured", prior: "assumed" } as const;

/** The lines a belief's card puts above the assumption: what the planner uses and what that rests on. */
export function BeliefLines({ read, belief }: { read: ModelRead; belief: Belief | undefined }) {
  if (!belief) {
    return (
      <dd className={`lcars-belief__unanswered${read.state === "failed" ? " is-failed" : ""}`}>
        {read.state === "pending" ? "Loading…" : read.state === "failed" ? read.message : "The planner model is unavailable."}
      </dd>
    );
  }
  return (
    <>
      <dt>The planner uses</dt>
      <dd className={`lcars-belief__source is-${SOURCE[belief.provenance]}`}>
        {withUnit(belief.value, belief.unit)} · {SOURCE[belief.provenance]}
      </dd>
      <dt>{belief.provenance === "measured" ? "Measured from" : "Observed so far"}</dt>
      <dd>
        {belief.samples} {belief.sampleUnit}
      </dd>
    </>
  );
}

/** What a belief's card says about the assumption; the half-life comes from its knob, never a number of our own. */
export function BeliefNote({ knobs }: { knobs: readonly Knob[] }) {
  const halfLife = knobs.find((k) => k.name === HALF_LIFE_KNOB)?.value;
  return (
    <p className="lcars-belief__note">
      This knob is the assumption. A measured value replaces it by itself as ships finish cycles, flights and refuels.
      {halfLife !== undefined && ` An observation ${formatNumber(halfLife)} h old counts half as much as a fresh one.`}
    </p>
  );
}

/** Credits per cycle, field by field: the block of the credits belief's card. */
export function FieldTable({ model }: { model: CalibratedModel }) {
  const own = new Set(model.provenance.waypointsWithOwnAverage);
  const fields = Object.entries(model.creditsPerCycleByWaypoint).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  return (
    <div className="lcars-belief__block">
      <h4 className="lcars-belief__heading">Field by field</h4>
      <p className="lcars-belief__note">
        {fields.filter(([waypoint]) => own.has(waypoint)).length} of {fields.length} fields measured · fleet average {formatNumber(model.fleetCreditsPerCycle)} cr
      </p>
      {fields.length === 0 ? (
        <p className="lcars-belief__note">No field is known to the planner yet</p>
      ) : (
        <table className="lcars-autopilot-section__table">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Credits per cycle</th>
              <th scope="col">Scored on</th>
            </tr>
          </thead>
          <tbody>
            {fields.map(([waypoint, credits]) => (
              <tr key={waypoint}>
                <th scope="row">{waypoint}</th>
                <td className="lcars-belief__value">{withUnit(credits, "cr")}</td>
                <td>{own.has(waypoint) ? "own average" : "fleet average"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
