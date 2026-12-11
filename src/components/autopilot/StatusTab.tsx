import type { Ship } from "../../api/agentService";
import { useAnomaliesDigestQuery, useMetricsContextQuery, useShipsQuery, useShipTaskReads } from "../../hooks/queries";
import { shipHref } from "../../routing/route";
import { formatEventTime } from "../../utils/eventLog";
import { ProblemDetails } from "../common/Disclosure";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { KindDot } from "../fleet/KindDot";
import { workKindLabel } from "../fleet/fleetView";
import { deliveryWords, problemWords } from "./anomalyWording";
import { CreditsPerHourChart } from "./CreditsPerHourChart";
import { ANOMALIES_NOT_CONFIGURED, groupProblems, problemPlace, type OpenProblem } from "./openProblems";
import { planRows } from "./planRows";
import "./StatusTab.css";

const METRICS_NOT_CONFIGURED = "Metrics rollups aren't configured on this deployment.";

function Problem({ problem, ships }: { problem: OpenProblem; ships: readonly Ship[] }) {
  const { title, sentence, detail } = problemWords(problem.type, problem.detail);
  return (
    <li className="lcars-autopilot-section__card lcars-autopilot-section__card--red lcars-autopilot-status__problem">
      <div className="lcars-autopilot-status__problem-head">
        <span className="lcars-autopilot-status__problem-type">{title}</span>
        <span className="lcars-autopilot-status__problem-meta">
          fired {problem.fired}× · last {formatEventTime(problem.detectedAt)}
        </span>
      </div>
      <div className="lcars-autopilot-status__problem-detail">{problemPlace(problem.detail, ships).where}</div>
      {sentence && <div className="lcars-autopilot-status__problem-detail">{sentence}</div>}
      {detail && <ProblemDetails title={title} detail={detail} />}
      <span
        className={`lcars-autopilot-status__delivery ${problem.deliveredAt ? "is-delivered" : "is-pending"}`}
      >
        {deliveryWords(problem.deliveredAt, problem.deliveryAttempts)}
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
  // The Plan panel of this tab reads the same ships (one query key, one request): without it a card names the ship alone.
  const ships = useShipsQuery().data ?? [];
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
                  <Problem key={p.dedupeKey} problem={p} ships={ships} />
                ))}
              </ul>
            )}
          </>
        );
      }}
    </QueryState>
  );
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
          <table className="lcars-autopilot-section__table">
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
