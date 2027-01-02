import { useState } from "react";

import { useAnomaliesDigestQuery, useAutopilotStatusQuery, useFleetEarningsQuery, useShipsQuery, useShipTaskReads, type TaskRead } from "../../hooks/queries";
import { useOperator } from "../../context/OperatorContext";
import { actorName } from "../../utils/actorName";
import { knownMoney } from "../../utils/earnings";
import { formatEventTime } from "../../utils/eventLog";
import { formatNumber } from "../../utils/formatNumber";
import { ProblemDetails } from "../common/Disclosure";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { FLEET_EARNINGS_HOURS, type Ship } from "../../api/agentService";
import { KindDot } from "../fleet/KindDot";
import { pinWords, whereSentence, workKindLabel } from "../fleet/fleetView";
import { ShipLinks } from "../ship/ShipLinks";
import { AcknowledgeButton } from "./AcknowledgeButton";
import { deliveryWords, problemWords } from "./anomalyWording";
import { CreditsPerHourChart } from "./CreditsPerHourChart";
import { ANOMALIES_NOT_CONFIGURED, noneOpenWords, problemPlace, splitProblems, type OpenProblem } from "./openProblems";
import { planRows, type PlanRow } from "./planRows";
import { NO_ANSWER, averageWords, useAutopilotFacts } from "./useAutopilotFacts";
import { ShipAssign } from "./ShipAssign";
import { pauseWords } from "../fleet/pauseWords";
import { RoutineLine } from "../routine/RoutineLine";
import { useRoutineView } from "../routine/useRoutine";
import { RepairLink } from "../ship/RepairLink";
import { SHIP_CONDITION_TYPE } from "../ship/shipCondition";
import "./StatusTab.css";

const credits = (value: number | null) => (value === null ? NO_ANSWER : `${formatNumber(value)} cr`);

const problemKey = (p: OpenProblem) => `p:${p.dedupeKey}`;
const shipKey = (r: PlanRow) => `s:${r.symbol}`;
const kindWords = (row: PlanRow) => `${workKindLabel(row.kind)} · ${row.phase ?? "—"}`;

/**
 * The key of the picked row, and the click that picks one. Until a click the first row is shown, and it is stored once
 * the digest has answered (before that a problem may still arrive above it). A picked problem keeps the pick: once
 * acknowledged it is still its card (`acknowledged`, listed or not), and once gone from an answered digest the card says
 * so, never another problem in silence. A picked ship that is gone gives the pick to the first row, but only if the ships
 * read answered: a failed poll shows the first row and keeps the pick.
 */
function usePick(keys: readonly string[], acknowledged: readonly string[], digestAnswered: boolean, shipsAnswered: boolean) {
  const [stored, setStored] = useState<string | null>(null);
  const first = keys[0];
  const held = stored !== null && (keys.includes(stored) || acknowledged.includes(stored));
  const gone = !held && digestAnswered && stored?.startsWith("p:") === true;
  if (stored === null) {
    if (digestAnswered && first !== undefined) setStored(first);
  } else if (!held && stored.startsWith("s:") && shipsAnswered) {
    setStored(first ?? null);
  }
  return { shown: held || gone ? stored : first, pick: setStored };
}

/** Cr/h with the average and the note, what was invested (never inside the earnings), and the chart: one earnings read. */
function TopLine() {
  const facts = useAutopilotFacts();
  const earnings = useFleetEarningsQuery();
  // A value exists only while the read is success: a failed refetch keeps old data, which is not shown.
  const total = earnings.status === "success" ? earnings.data.total : undefined;
  const unexplained = total?.money?.unexplained ?? 0;
  return (
    <div className="lcars-autopilot-status__top">
      <p className="lcars-autopilot-status__fact">
        <span>Credits per hour</span>
        <b>{facts.creditsPerHour}</b>
      </p>
      <p className="lcars-autopilot-status__average">
        {averageWords(facts)}
        {facts.note !== null && <span className="lcars-autopilot-status__since">{facts.note}</span>}
      </p>
      <p className="lcars-autopilot-status__fact lcars-autopilot-status__fact--beside">
        <span>Investments, {FLEET_EARNINGS_HOURS} h</span>
        <b>{credits(knownMoney(total?.money?.investment, total?.covered ?? false))}</b>
      </p>
      {unexplained !== 0 && (
        <p className="lcars-autopilot-status__fact lcars-autopilot-status__fact--beside">
          <span>Unexplained, {FLEET_EARNINGS_HOURS} h</span>
          <b>{credits(unexplained)}</b>
        </p>
      )}
      <QueryState query={earnings}>
        {(data) => (
          <CreditsPerHourChart
            // Not `knownMoney`: an uncovered hour is a gap even when it has money.
            hours={data.buckets.map((b) => ({ end: b.end, perHour: b.covered && b.money ? b.money.net : null }))}
          />
        )}
      </QueryState>
    </div>
  );
}

/** Who acknowledged it and when. The service sends the account's id and no name; an id is never shown. */
function AcknowledgedBy({ actor, at }: { actor: string | null; at: string }) {
  const { userId } = useOperator();
  const who = actorName(actor, userId) ?? "an unknown account";
  const when = Number.isNaN(Date.parse(at)) ? "time not known" : new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  return (
    <p className="lcars-autopilot-status__meta">
      Acknowledged by {who} · {when}
    </p>
  );
}

function ProblemCard({ problem, ships }: { problem: OpenProblem; ships: readonly Ship[] }) {
  const { title, sentence, detail } = problemWords(problem.type, problem.detail);
  const { where, shipSymbol } = problemPlace(problem.detail, ships);
  const ship = ships.find((s) => s.symbol === shipSymbol);
  return (
    <section className="lcars-autopilot-status__card" aria-label="Problem">
      <h3 className={`lcars-autopilot-status__card-title${problem.acknowledgement ? "" : " is-problem"}`}>{title}</h3>
      <p>{where}</p>
      {sentence && <p>{sentence}</p>}
      <p className="lcars-autopilot-status__meta">
        since {formatEventTime(problem.firstDetectedAt)} · fired {problem.fired}× · last {formatEventTime(problem.detectedAt)}
      </p>
      <p className={`lcars-autopilot-status__delivery ${problem.deliveredAt ? "is-delivered" : "is-pending"}`}>
        {deliveryWords(problem.deliveredAt, problem.deliveryAttempts)}
      </p>
      {problem.acknowledgement && <AcknowledgedBy {...problem.acknowledgement} />}
      {detail && <ProblemDetails title={title} detail={detail} />}
      {problem.type === SHIP_CONDITION_TYPE && shipSymbol !== null && <RepairLink symbol={shipSymbol} />}
      {ship && <ShipLinks ship={ship} />}
      <AcknowledgeButton dedupeKey={problem.dedupeKey} acknowledged={Boolean(problem.acknowledgement)} />
    </section>
  );
}

function ShipPlanCard({ ship, row, read }: { ship: Ship; row: PlanRow; read: TaskRead }) {
  const noTarget = row.kind === "none" || row.kind === "unknown" || row.kind === "manual";
  const { data: snapshot } = useAutopilotStatusQuery();
  const view = useRoutineView(read);
  const steps = view?.type === "steps" ? view : null;
  return (
    <section className="lcars-autopilot-status__card" aria-label="Ship">
      <h3 className="lcars-autopilot-status__card-title">{row.symbol}</h3>
      <p>{whereSentence(ship)}</p>
      <dl className="lcars-autopilot-status__task">
        <dt>Task</dt>
        <dd>
          <KindDot kind={row.kind} />
          {steps ? workKindLabel(row.kind) : kindWords(row)}
        </dd>
        <dt>Target</dt>
        <dd>{noTarget ? "—" : (row.target ?? "No target yet")}</dd>
      </dl>
      {steps && <RoutineLine view={steps} ship={ship} pause={pauseWords(snapshot, steps.task)} />}
      {view?.type === "note" && <p>{view.text}</p>}
      {read?.pinnedKind && <p className="lcars-autopilot-status__pin">{pinWords(read.pinnedKind, row.kind === "manual", read.unable)}</p>}
      <ShipAssign symbol={row.symbol} carries={ship.cargo.units > 0} list />
      <ShipLinks ship={ship} />
    </section>
  );
}

/** The rows of the open or of the acknowledged problems; a click picks one. */
function ProblemRows({
  problems,
  ships,
  shown,
  onPick,
}: {
  problems: readonly OpenProblem[];
  ships: readonly Ship[];
  shown: string | null | undefined;
  onPick: (key: string) => void;
}) {
  return (
    <ul className="lcars-autopilot-status__rows">
      {problems.map((p) => (
        <li key={p.dedupeKey}>
          <button
            type="button"
            className={`lcars-autopilot-status__row${p.acknowledgement ? "" : " lcars-autopilot-status__row--problem"}`}
            aria-pressed={problemKey(p) === shown}
            onClick={() => { onPick(problemKey(p)); }}
          >
            <span className="lcars-autopilot-status__name">{problemWords(p.type, p.detail).title}</span>
            <span className="lcars-autopilot-status__sub">{problemPlace(p.detail, ships).where}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The Status tab: one line of earnings with the chart, then one list (open problems, the plan by ship) with the card of
 * the picked row beside it, and under the open problems one closed line with the acknowledged ones (meta#514). One
 * problem per `dedupeKey` of the digest the band reads (no params, so the open count is the band's count); "fired n×" counts inside that digest's window and row cap, so it is a floor. A task read that has not
 * answered is "Task unknown", never "Idle pool" (only a 404 says that).
 */
export function StatusTab() {
  const digest = useAnomaliesDigestQuery();
  const shipsQuery = useShipsQuery();
  const tasks = useShipTaskReads(shipsQuery.data);
  const ships = shipsQuery.data ?? [];
  // A failed read gives no rows of its own: the list shows its error instead.
  const { open, acknowledged } =
    digest.status === "success" && digest.data ? splitProblems(digest.data.anomalies) : { open: [], acknowledged: [] };
  const [listed, setListed] = useState(false);
  const rows = shipsQuery.status === "success" ? planRows(ships, tasks) : [];
  const { shown, pick } = usePick(
    [...open.map(problemKey), ...rows.map(shipKey)],
    acknowledged.map(problemKey),
    digest.status === "success" && Boolean(digest.data),
    shipsQuery.status === "success",
  );
  const problem = [...open, ...acknowledged].find((p) => problemKey(p) === shown);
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
                    <span>{open.length} open</span>
                  </div>
                  {open.length === 0 ? (
                    <p className="lcars-autopilot-section__note">{noneOpenWords(acknowledged.length)}</p>
                  ) : (
                    <ProblemRows problems={open} ships={ships} shown={shown} onPick={pick} />
                  )}
                  {acknowledged.length > 0 && (
                    <>
                      <button
                        type="button"
                        className="lcars-autopilot-status__acknowledged"
                        aria-expanded={listed}
                        onClick={() => { setListed((l) => !l); }}
                      >
                        Acknowledged · {acknowledged.length}
                      </button>
                      {listed && <ProblemRows problems={acknowledged} ships={ships} shown={shown} onPick={pick} />}
                    </>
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
          {!problem && shown?.startsWith("p:") && (
            <section className="lcars-autopilot-status__card" aria-label="Problem">
              <p>This problem is no longer in the digest.</p>
            </section>
          )}
          {row && ship && <ShipPlanCard key={row.symbol} ship={ship} row={row} read={tasks.get(row.symbol)} />}
        </div>
      </div>
    </div>
  );
}
