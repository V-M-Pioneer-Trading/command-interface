import { useState } from "react";
import { useShipsQuery, useShipTaskReads } from "../../hooks/queries";
import { shipHref } from "../../routing/route";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { StatusPill } from "../common/StatusPill";
import { ALL, WORK_KINDS, fleetView, type Chosen, type Gauge, type WorkKind } from "./fleetView";
import "./FleetSection.css";

const LABEL = new Map(WORK_KINDS.map((k) => [k.value, k.label]));
const label = (kind: WorkKind) => LABEL.get(kind) ?? kind;

function KindDot({ kind }: { kind: WorkKind }) {
  return <span aria-hidden="true" className={`lcars-fleet__dot lcars-fleet__dot--${kind}`} />;
}

function GaugeCell({ gauge, name }: { gauge: Gauge; name: "fuel" | "cargo" }) {
  if (gauge.fraction === null) return <span className="lcars-fleet__none" data-gauge={name}>—</span>;
  const percent = Math.round(gauge.fraction * 100);
  return (
    <span className="lcars-fleet__gauge" data-gauge={name} title={`${String(gauge.current)}/${String(gauge.capacity)}`}>
      <span className="lcars-fleet__track" aria-hidden="true">
        <span className={`lcars-fleet__fill lcars-fleet__fill--${name}`} style={{ width: `${String(percent)}%` }} />
      </span>
      <span className="lcars-fleet__percent">{percent}%</span>
    </span>
  );
}

/** `#/fleet`: every ship, by kind of work and system; read only. */
export function FleetSection() {
  const shipsQuery = useShipsQuery();
  const ships = shipsQuery.data;
  const tasks = useShipTaskReads(ships);
  const [chosen, setChosen] = useState<Chosen>({ kind: ALL, system: ALL });

  const view = fleetView(ships ?? [], tasks, chosen);
  // A chosen kind or system that has no ship left falls back to All. Setting the state back during render (React's
  // "adjust state when a prop changes") makes the fallback stick: a value that returns later is not chosen again.
  if (view.kind !== chosen.kind || view.system !== chosen.system) setChosen({ kind: view.kind, system: view.system });

  return (
    <div className="lcars-fleet">
      <QueryState query={shipsQuery} empty="Sign in to see the fleet.">
        {(all) =>
          all.length === 0 ? (
            <p className="lcars-fleet__empty">No ships</p>
          ) : (
            <>
              <div className="lcars-fleet__head">
                <h2 className="lcars-fleet__title">Fleet · {view.total} ships</h2>
              </div>
              <div className="lcars-fleet__mix">
                <div className="lcars-fleet__bar" aria-hidden="true">
                  {view.kinds.map((k) => (
                    <span key={k.value} className={`lcars-fleet__seg lcars-fleet__dot--${k.value}`} style={{ flex: `${String(k.count)} 0 0` }} />
                  ))}
                </div>
                <ul className="lcars-fleet__legend">
                  {view.kinds.map((k) => (
                    <li key={k.value} className="lcars-fleet__legend-item">
                      <KindDot kind={k.value} />
                      {label(k.value)} <b>{k.count}</b>
                    </li>
                  ))}
                </ul>
              </div>
              <Panel title="Ships" accent="blue" className="lcars-fleet__panel">
                <div className="lcars-fleet__filters">
                  <JoinedButtons
                    label="Kind of work"
                    accent="blue"
                    options={[ALL, ...view.kinds.map((k) => k.value)]}
                    value={view.kind}
                    onChange={(kind) => { setChosen({ ...view, kind }); }}
                    labelOf={(kind) =>
                      kind === ALL ? (
                        `All ${String(view.total)}`
                      ) : (
                        <>
                          <KindDot kind={kind} />
                          {`${label(kind)} ${String(view.kinds.find((k) => k.value === kind)?.count ?? 0)}`}
                        </>
                      )
                    }
                  />
                  <JoinedButtons
                    label="System"
                    accent="lavender"
                    options={[ALL, ...view.systems.map((s) => s.value)]}
                    value={view.system}
                    onChange={(system) => { setChosen({ ...view, system }); }}
                    labelOf={(system) =>
                      system === ALL
                        ? "All systems"
                        : `${system} ${String(view.systems.find((s) => s.value === system)?.count ?? 0)}`
                    }
                  />
                </div>
                {view.rows.length === 0 ? (
                  <p className="lcars-fleet__empty">No ships match</p>
                ) : (
                  <table className="lcars-fleet__table">
                    <thead>
                      <tr>
                        <th scope="col">Ship</th>
                        <th scope="col">Where</th>
                        <th scope="col">Status</th>
                        <th scope="col">Task · phase</th>
                        <th scope="col">Fuel</th>
                        <th scope="col">Cargo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.rows.map((row) => (
                        <tr key={row.symbol}>
                          <td>
                            <a className="lcars-fleet__ship" href={shipHref(row.symbol)}>{row.symbol}</a>
                          </td>
                          <td className="lcars-fleet__where">{row.where}</td>
                          <td><StatusPill status={row.status} /></td>
                          <td className="lcars-fleet__task">
                            <KindDot kind={row.kind} />
                            {label(row.kind)}
                            <span className="lcars-fleet__phase">· {row.phase ?? "—"}</span>
                          </td>
                          <td><GaugeCell gauge={row.fuel} name="fuel" /></td>
                          <td><GaugeCell gauge={row.cargo} name="cargo" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
            </>
          )
        }
      </QueryState>
    </div>
  );
}
