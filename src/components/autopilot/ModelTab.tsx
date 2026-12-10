import type { CalibratedModel, Knob } from "../../api/automationService";
import { useKnobsQuery, usePlannerModelQuery } from "../../hooks/queries";
import { autopilotHref } from "../../routing/route";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { HALF_LIFE_KNOB, modelBeliefs, type Belief } from "./knobCatalogue";
import "./ModelTab.css";

const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

function BeliefRow({ belief }: { belief: Belief }) {
  const measured = belief.provenance === "measured";
  return (
    <tr>
      <th scope="row" className="lcars-autopilot-model__fact">{belief.label}</th>
      <td className="lcars-autopilot-model__value">
        {number(belief.value)} <span className="lcars-autopilot-model__unit">{belief.unit}</span>
      </td>
      <td>
        <span className={`lcars-autopilot-model__source ${measured ? "is-measured" : "is-assumed"}`}>
          {measured ? "Measured" : "Assumed"}
        </span>
      </td>
      <td className="lcars-autopilot-model__evidence">
        {belief.samples} {belief.sampleUnit}
      </td>
      <td className="lcars-autopilot-model__prior">
        {belief.priorKnob ? (
          <a className="lcars-autopilot-section__link" href={autopilotHref("knobs")}>{belief.priorKnob.name}</a>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}

function Fields({ model }: { model: CalibratedModel }) {
  const own = new Set(model.provenance.waypointsWithOwnAverage);
  const fields = Object.entries(model.creditsPerCycleByWaypoint).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  return (
    <>
      <p className="lcars-autopilot-section__note">
        {fields.filter(([waypoint]) => own.has(waypoint)).length} of {fields.length} fields measured · fleet average {number(model.fleetCreditsPerCycle)} cr
      </p>
      {fields.length === 0 ? (
        <p className="lcars-autopilot-section__note">No field is known to the planner yet</p>
      ) : (
        <table className="lcars-autopilot-model__fields">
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
                <th scope="row" className="lcars-autopilot-model__fact">{waypoint}</th>
                <td className="lcars-autopilot-model__value">{number(credits)} <span className="lcars-autopilot-model__unit">cr</span></td>
                <td>{own.has(waypoint) ? "own average" : "fleet average"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/** What a belief's value falls back to when nothing has been measured; only read from the knob, never a number of our own. */
function halfLifeOf(knobs: readonly Knob[] | undefined): number | null {
  return knobs?.find((k) => k.name === HALF_LIFE_KNOB)?.value ?? null;
}

/** The Model tab: the planner's four beliefs, each measured or still assumed, and the credits per cycle field by field. */
export function ModelTab() {
  const model = usePlannerModelQuery();
  const knobs = useKnobsQuery();
  const halfLife = halfLifeOf(knobs.data);
  return (
    <QueryState query={model} empty="The planner model is unavailable.">
      {(data) => {
        const { beliefs, measured } = modelBeliefs(data, knobs.data);
        return (
          <div className="lcars-autopilot-model">
            <div className="lcars-autopilot-model__headline">
              <strong className="lcars-autopilot-model__count">{measured} / {beliefs.length}</strong>
              <span>
                beliefs measured from the fleet&apos;s own history
                {measured < beliefs.length && ` · the other ${String(beliefs.length - measured)} are assumptions`}
              </span>
            </div>
            <div className="lcars-autopilot-model__body">
              <div className="lcars-autopilot-model__main">
                <Panel title="What the planner believes" accent="blue">
                  <table className="lcars-autopilot-model__beliefs">
                    <thead>
                      <tr>
                        <th scope="col">Fact</th>
                        <th scope="col">In use</th>
                        <th scope="col">Source</th>
                        <th scope="col">Evidence</th>
                        <th scope="col">Until measured, taken from</th>
                      </tr>
                    </thead>
                    <tbody>
                      {beliefs.map((belief) => (
                        <BeliefRow key={belief.key} belief={belief} />
                      ))}
                    </tbody>
                  </table>
                </Panel>
                <Panel title="Credits per cycle, field by field" accent="orange">
                  <Fields model={data} />
                </Panel>
              </div>
              <Panel title="How it learns" accent="lavender" className="lcars-autopilot-model__learns">
                <p className="lcars-autopilot-section__note">
                  Measured replaces assumed as ships finish cycles, flights and refuels. Nobody has to turn a knob.
                </p>
                {halfLife !== null && (
                  <p className="lcars-autopilot-section__note">
                    Old observations fade: one that is {number(halfLife)} h old counts half as much as a fresh one.
                  </p>
                )}
                <p className="lcars-autopilot-section__note">
                  <a className="lcars-autopilot-section__link" href={autopilotHref("knobs")}>
                    Edit the assumptions in Knobs ›
                  </a>
                </p>
              </Panel>
            </div>
          </div>
        );
      }}
    </QueryState>
  );
}
