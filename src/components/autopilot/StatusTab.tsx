import { useAnomaliesDigestQuery, useMetricsContextQuery, useShipsQuery, useShipTaskReads } from "../../hooks/queries";
import { shipHref } from "../../routing/route";
import { formatEventDetail, formatEventTime } from "../../utils/eventLog";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { workKindLabel, type WorkKind } from "../fleet/fleetView";
import { CreditsPerHourChart } from "./CreditsPerHourChart";
import { groupProblems, type OpenProblem } from "./openProblems";
import { planRows } from "./planRows";
import "./StatusTab.css";

const METRICS_NOT_CONFIGURED = "Metrics rollups aren't configured on this deployment.";
const ANOMALIES_NOT_CONFIGURED = "Anomaly detection isn't configured on this deployment (no webhook set).";

function Problem({ problem }: { problem: OpenProblem }) {
  const detail = formatEventDetail(problem.detail);
  return (
    <li className="lcars-autopilot-status__problem">
      <div className="lcars-autopilot-status__problem-head">
        <span className="lcars-autopilot-status__problem-type">{problem.type}</span>
        <span className="lcars-autopilot-status__problem-meta">
          fired {problem.fired}× · {formatEventTime(problem.detectedAt)}
        </span>
      </div>
      {detail && <div className="lcars-autopilot-status__problem-detail">{detail}</div>}
      <span
        className={`lcars-autopilot-status__delivery ${problem.deliveredAt ? "is-delivered" : "is-pending"}`}
      >
        {problem.deliveredAt
          ? "Delivered"
          : `Pending (${String(problem.deliveryAttempts)} attempt${problem.deliveryAttempts === 1 ? "" : "s"})`}
      </span>
    </li>
  );
}

/**
 * One problem per `dedupeKey` of the digest the band reads (no params, so this count is the band's count). The
 * "fired n×" of a problem counts inside that digest's window and row cap, so it is a floor.
 */
function Problems() {
  const digest = useAnomaliesDigestQuery();
  return (
    <QueryState query={digest} notConfigured={ANOMALIES_NOT_CONFIGURED} empty={ANOMALIES_NOT_CONFIGURED}>
      {(data) => {
        const problems = groupProblems(data.anomalies);
        return (
          <>
            <div className="lcars-autopilot-section__bar lcars-autopilot-section__bar--red">
              <span>Problems</span>
              <span>{problems.length} open</span>
            </div>
            {problems.length === 0 ? (
              <p className="lcars-autopilot-section__note">No open problems</p>
            ) : (
              <ul className="lcars-autopilot-status__problems">
                {problems.map((p) => (
                  <Problem key={p.dedupeKey} problem={p} />
                ))}
              </ul>
            )}
          </>
        );
      }}
    </QueryState>
  );
}

function KindDot({ kind }: { kind: WorkKind }) {
  return <span aria-hidden="true" className={`lcars-autopilot-status__dot lcars-autopilot-status__dot--${kind}`} />;
}

/** What each ship is on. A task read that has not answered is "Task unknown", never "No task" (only a 404 says that). */
function Plan() {
  const shipsQuery = useShipsQuery();
  const tasks = useShipTaskReads(shipsQuery.data);
  return (
    <QueryState query={shipsQuery} empty="Sign in to see the fleet.">
      {(ships) => {
        const rows = planRows(ships, tasks);
        if (rows.length === 0) return <p className="lcars-autopilot-section__note">No ships</p>;
        return (
          <table className="lcars-autopilot-status__plan">
            <thead>
              <tr>
                <th scope="col">Ship</th>
                <th scope="col">Task</th>
                <th scope="col">Phase</th>
                <th scope="col">Target</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.symbol}>
                  <td><a className="lcars-autopilot-status__ship" href={shipHref(row.symbol)}>{row.symbol}</a></td>
                  <td>
                    <KindDot kind={row.kind} />
                    {workKindLabel(row.kind)}
                  </td>
                  <td>{row.phase ?? "—"}</td>
                  <td>
                    {row.kind === "none" || row.kind === "unknown" ? "—" : (row.target ?? "No target yet")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      }}
    </QueryState>
  );
}

/** The Status tab: the chart, open problems, and the plan by ship. */
export function StatusTab() {
  // The chart keeps today's 20 rollups; mounted here only, so the other tabs do not poll it.
  const metrics = useMetricsContextQuery({ rollupLimit: 20 });
  return (
    <div className="lcars-autopilot-status">
      <div className="lcars-autopilot-status__left">
        <Panel title="Credits per hour" accent="blue" className="lcars-autopilot-status__chart">
          <QueryState query={metrics} notConfigured={METRICS_NOT_CONFIGURED} empty={METRICS_NOT_CONFIGURED}>
            {(data) => <CreditsPerHourChart rollups={data.rollups} />}
          </QueryState>
        </Panel>
        <Panel title="Open problems" accent="lavender" className="lcars-autopilot-status__problems-panel">
          <Problems />
        </Panel>
      </div>
      <Panel title="Plan by ship" accent="orange" className="lcars-autopilot-status__plan-panel">
        <Plan />
      </Panel>
    </div>
  );
}
