import { useState } from "react";
import type { Ship } from "../../api/agentService";
import { useAnomaliesDigestQuery, useMetricsContextQuery, useShipsQuery, useShipTaskReads, type TaskRead } from "../../hooks/queries";
import { formatEventTime } from "../../utils/eventLog";
import { ProblemDetails } from "../common/Disclosure";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { KindDot } from "../fleet/KindDot";
import { pinWords, whereSentence, workKindLabel } from "../fleet/fleetView";
import { ShipLinks } from "../ship/ShipLinks";
import { deliveryWords, problemWords } from "./anomalyWording";
import { CreditsPerHourChart } from "./CreditsPerHourChart";
import { ANOMALIES_NOT_CONFIGURED, groupProblems, problemPlace, type OpenProblem } from "./openProblems";
import { planRows, type PlanRow } from "./planRows";
import { averageWords, useAutopilotFacts } from "./useAutopilotFacts";
import { WhyThisWork } from "./WhyThisWork";
import "./StatusTab.css";

const METRICS_NOT_CONFIGURED = "Metrics rollups aren't configured on this deployment.";
/** The chart's read; the top line's numbers come from the same one. */
const CHART_READ = { rollupLimit: 20 };

const problemKey = (p: OpenProblem) => `p:${p.dedupeKey}`;
const shipKey = (r: PlanRow) => `s:${r.symbol}`;
const kindWords = (row: PlanRow) => `${workKindLabel(row.kind)} · ${row.phase ?? "—"}`;

/**
 * The key of the picked row, and the click that picks one. Until a click the first row is shown, and it is stored once
 * the digest has answered (before that a problem may still arrive above it). A stored row that is gone gives the pick to
 * the first row, but only if its own read answered: a failed poll shows the first row and keeps the pick.
 */
function usePick(keys: readonly string[], digestAnswered: boolean, shipsAnswered: boolean) {
  const [stored, setStored] = useState<string | null>(null);
  const first = keys[0];
  const held = stored !== null && keys.includes(stored);
  if (stored === null) {
    if (digestAnswered && first !== undefined) setStored(first);
  } else if (!held && (stored.startsWith("p:") ? digestAnswered : shipsAnswered)) {
    setStored(first ?? null);
  }
  return { shown: held ? stored : first, pick: setStored };
}

function TopLine() {
  const facts = useAutopilotFacts(CHART_READ);
  const metrics = useMetricsContextQuery(CHART_READ);
  return (
    <div className="lcars-autopilot-status__top">
      <p className="lcars-autopilot-status__fact">
        <span>Credits per hour</span>
        <b>{facts.creditsPerHour}</b>
      </p>
      <p className="lcars-autopilot-status__average">{averageWords(facts)}</p>
      <QueryState query={metrics} notConfigured={METRICS_NOT_CONFIGURED} empty={METRICS_NOT_CONFIGURED}>
        {(data) => <CreditsPerHourChart rollups={data.rollups} />}
      </QueryState>
    </div>
  );
}

function ProblemCard({ problem, ships }: { problem: OpenProblem; ships: readonly Ship[] }) {
  const { title, sentence, detail } = problemWords(problem.type, problem.detail);
  const { where, shipSymbol } = problemPlace(problem.detail, ships);
  const ship = ships.find((s) => s.symbol === shipSymbol);
  return (
    <section className="lcars-autopilot-status__card" aria-label="Problem">
      <h3 className="lcars-autopilot-status__card-title is-problem">{title}</h3>
      <p>{where}</p>
      {sentence && <p>{sentence}</p>}
      <p className="lcars-autopilot-status__meta">
        since {formatEventTime(problem.firstDetectedAt)} · fired {problem.fired}× · last {formatEventTime(problem.detectedAt)}
      </p>
      <p className={`lcars-autopilot-status__delivery ${problem.deliveredAt ? "is-delivered" : "is-pending"}`}>
        {deliveryWords(problem.deliveredAt, problem.deliveryAttempts)}
      </p>
      {detail && <ProblemDetails title={title} detail={detail} />}
      {ship && <ShipLinks ship={ship} />}
    </section>
  );
}

function ShipPlanCard({ ship, row, read }: { ship: Ship; row: PlanRow; read: TaskRead }) {
  const noTarget = row.kind === "none" || row.kind === "unknown" || row.kind === "manual";
  return (
    <section className="lcars-autopilot-status__card" aria-label="Ship">
      <h3 className="lcars-autopilot-status__card-title">{row.symbol}</h3>
      <p>{whereSentence(ship)}</p>
      <dl className="lcars-autopilot-status__task">
        <dt>Task</dt>
        <dd>
          <KindDot kind={row.kind} />
          {kindWords(row)}
        </dd>
        <dt>Target</dt>
        <dd>{noTarget ? "—" : (row.target ?? "No target yet")}</dd>
      </dl>
      {read?.pinnedKind && <p className="lcars-autopilot-status__pin">{pinWords(read.pinnedKind, row.kind === "manual", read.unable)}</p>}
      <WhyThisWork symbol={row.symbol} />
      <ShipLinks ship={ship} />
    </section>
  );
}

/**
 * The Status tab: one line of earnings with the chart, then one list (open problems, the plan by ship) with the card of
 * the picked row beside it. One problem per `dedupeKey` of the digest the band reads (no params, so this count is the
 * band's count); "fired n×" counts inside that digest's window and row cap, so it is a floor. A task read that has not
 * answered is "Task unknown", never "Idle pool" (only a 404 says that).
 */
export function StatusTab() {
  const digest = useAnomaliesDigestQuery();
  const shipsQuery = useShipsQuery();
  const tasks = useShipTaskReads(shipsQuery.data);
  const ships = shipsQuery.data ?? [];
  // A failed read gives no rows of its own: the list shows its error instead.
  const problems = digest.status === "success" && digest.data ? groupProblems(digest.data.anomalies) : [];
  const rows = shipsQuery.status === "success" ? planRows(ships, tasks) : [];
  const { shown, pick } = usePick(
    [...problems.map(problemKey), ...rows.map(shipKey)],
    digest.status === "success",
    shipsQuery.status === "success",
  );
  const problem = problems.find((p) => problemKey(p) === shown);
  const row = rows.find((r) => shipKey(r) === shown);
  const ship = ships.find((s) => s.symbol === row?.symbol);

  return (
    <div className="lcars-autopilot-status">
      <TopLine />
      <div className="lcars-autopilot-status__columns">
        <section className="lcars-autopilot-status__list" aria-label="Problems and plan">
          <Panel title="Problems first, then the plan by ship" accent="orange">
            <QueryState query={digest} notConfigured={ANOMALIES_NOT_CONFIGURED} empty={ANOMALIES_NOT_CONFIGURED}>
              {() => (
                <>
                  <div className="lcars-autopilot-section__bar lcars-autopilot-section__bar--red">
                    <span>Problems</span>
                    <span>{problems.length} open</span>
                  </div>
                  {problems.length === 0 ? (
                    <p className="lcars-autopilot-section__note">No open problems</p>
                  ) : (
                    <ul className="lcars-autopilot-status__rows">
                      {problems.map((p) => (
                        <li key={p.dedupeKey}>
                          <button
                            type="button"
                            className="lcars-autopilot-status__row lcars-autopilot-status__row--problem"
                            aria-pressed={problemKey(p) === shown}
                            onClick={() => { pick(problemKey(p)); }}
                          >
                            <span className="lcars-autopilot-status__name">{problemWords(p.type, p.detail).title}</span>
                            <span className="lcars-autopilot-status__sub">{problemPlace(p.detail, ships).where}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </QueryState>
            <h3 className="lcars-autopilot-status__heading">Plan by ship</h3>
            <QueryState query={shipsQuery}>
              {() =>
                rows.length === 0 ? (
                  <p className="lcars-autopilot-section__note">No ships</p>
                ) : (
                  <ul className="lcars-autopilot-status__rows">
                    {rows.map((r) => {
                      const of = ships.find((s) => s.symbol === r.symbol);
                      return (
                        <li key={r.symbol}>
                          <button
                            type="button"
                            className="lcars-autopilot-status__row"
                            aria-pressed={shipKey(r) === shown}
                            onClick={() => { pick(shipKey(r)); }}
                          >
                            <span className="lcars-autopilot-status__name">{r.symbol}</span>
                            <span className="lcars-autopilot-status__sub">{of && whereSentence(of)}</span>
                            <span className="lcars-autopilot-status__work">
                              <KindDot kind={r.kind} />
                              {kindWords(r)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            </QueryState>
          </Panel>
        </section>
        <div className="lcars-autopilot-status__side">
          {problem && <ProblemCard key={problem.dedupeKey} problem={problem} ships={ships} />}
          {row && ship && <ShipPlanCard key={row.symbol} ship={ship} row={row} read={tasks.get(row.symbol)} />}
        </div>
      </div>
    </div>
  );
}
