import { useState } from "react";

import type { RoutesEarnings, Ship } from "../../api/agentService";
import type { Routine, ShipTask } from "../../api/automationService";
import { useAutopilotStatusQuery, useRouteEarningsQuery, useRoutinesQuery, useShipTaskListQuery, useShipsQuery } from "../../hooks/queries";
import { shipHref } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { QueryState } from "../common/QueryState";
import { KindDot } from "../fleet/KindDot";
import { collator, failureCountOf, kindOf, workKindLabel } from "../fleet/fleetView";
import { pauseWords } from "../fleet/pauseWords";
import { readRoutine, stepsOf, type RoutineNode, type RoutineStep } from "../routine/readRoutine";
import { actionWords, byItselfWords, loopWords, placeWords, routineSentence, routineStepWords } from "../routine/routineWords";
import { useStepState } from "../routine/useRoutine";
import "./RoutinesTab.css";

/** The window of the net a routine's row shows. */
const NET_WINDOW = "6h";

/** The steps to draw: the routine as the one rule reads it, or, where it cannot, its actions in order and no loop. */
function nodesOf(routine: Routine): { nodes: RoutineNode[]; readable: boolean } {
  const read = readRoutine(routine);
  if (read) return { nodes: read, readable: true };
  const nodes = routine.steps.flatMap((s) => ("action" in s ? [{ name: s.name, action: s.action, place: s.place }] : []));
  return { nodes: nodes.map((s, i) => ({ step: { ...s, number: i + 1 } })), readable: false };
}

/** The kind's net over the window, the sum of its rows; `null` (a dash) while unread, not covered or partly not read. */
function netOf(read: RoutesEarnings | undefined, kind: string): number | null {
  if (!read?.covered || read.countsSince === null) return null;
  let net = 0;
  for (const row of read.rows.filter((r) => r.kind === kind)) {
    if (row.money === null) return null;
    net += row.money.net;
  }
  return Math.round(net);
}

const netWords = (net: number | null) => (net === null ? "—" : `${net > 0 ? "+" : net < 0 ? "−" : ""}${formatNumber(Math.abs(net))} cr`);
const count = (n: number | null, one: string) => `${n === null ? "—" : String(n)} ${one}${n === 1 ? "" : "s"}`;

const colorOf = (kind: string) => ({ "--routine-kind": `var(--kind-${kind}, var(--kind-unknown))` }) as React.CSSProperties;

/** The ships working a routine, by number. A manual ship and one without a task are on none. */
const onRoutine = (tasks: readonly ShipTask[], kind: string) =>
  tasks.filter((t) => kindOf(t) === kind).sort((a, b) => collator.compare(a.shipSymbol, b.shipSymbol));

function ShipOnStep({ ship, task, step, nodes, pause }: { ship: Ship | undefined; task: ShipTask; step: RoutineStep; nodes: RoutineNode[]; pause: string | null }) {
  return (
    <li className={`lcars-routines__on${failureCountOf(task) > 0 ? " is-failing" : ""}`}>
      <span className="lcars-routines__on-text">
        <b>{task.shipSymbol}</b>
        {ship && <Waits view={{ type: "steps", task, nodes, current: step }} ship={ship} pause={pause} />}
      </span>
      <a href={shipHref(task.shipSymbol)}>Open ship ›</a>
    </li>
  );
}

/** What the ship waits for, in the words its own card uses. */
function Waits({ view, ship, pause }: { view: Parameters<typeof useStepState>[0]; ship: Ship; pause: string | null }) {
  const { stopped, failure, wait } = useStepState(view, ship, pause);
  const words = [stopped ? "Stopped: nothing is sent until a cycle is confirmed again" : pause, failure, wait].filter((w) => w !== null);
  return words.length === 0 ? null : <span className="lcars-routines__waits">{words.join(" · ")}</span>;
}

function RoutineView({ routine, tasks, net }: { routine: Routine; tasks: readonly ShipTask[] | undefined; net: number | null }) {
  const ships = useShipsQuery().data;
  const { data: snapshot } = useAutopilotStatusQuery();
  const [picked, setPicked] = useState<string | null>(null);
  const { nodes, readable } = nodesOf(routine);
  const steps = stepsOf(nodes);
  const shown = steps.find((s) => s.name === picked) ?? steps[0];
  const working = tasks && onRoutine(tasks, routine.kind);
  const on = (step: RoutineStep) => working?.filter((t) => t.phase === step.name) ?? [];
  const sentence = routineSentence(routine.kind);

  const list = (of: readonly RoutineNode[]) => (
    <ol className="lcars-routine__steps">
      {of.map((node) => {
        if ("step" in node) {
          const { step } = node;
          return (
            <li key={step.name} data-step={step.name}>
              <button type="button" className="lcars-routines__step" aria-pressed={step === shown} onClick={() => { setPicked(step.name); }}>
                <span className="lcars-routine__number">{step.number}</span>
                <span className="lcars-routine__text">
                  <span>{routineStepWords(step)}</span>
                  <span className="lcars-routines__stored">{[step.name, step.action, step.place].filter((w) => w !== null).join(" · ")}</span>
                </span>
                <span className="lcars-routines__blocks">
                  {on(step).map((t) => (
                    <b key={t.shipSymbol} title={t.shipSymbol} className={`lcars-routines__ship${failureCountOf(t) > 0 ? " is-failing" : ""}`}>
                      {t.shipSymbol.slice(t.shipSymbol.lastIndexOf("-") + 1)}
                    </b>
                  ))}
                </span>
              </button>
            </li>
          );
        }
        const first = stepsOf(node.nodes)[0];
        return (
          <li key={`loop ${first?.name ?? ""} ${String(node.condition)}`} className="lcars-routine__loop" data-loop>
            <p className="lcars-routine__until">
              <span aria-hidden="true">↻</span>
              <span>{loopWords(node.condition)}</span>
            </p>
            {list(node.nodes)}
          </li>
        );
      })}
    </ol>
  );

  return (
    <>
      <div className="lcars-routines__flow" style={colorOf(routine.kind)}>
        <h3 className="lcars-routines__title">{workKindLabel(routine.kind)}</h3>
        <p className="lcars-routines__facts">
          {count(working?.length ?? null, "ship")} on it · {netWords(net)} over 6 h
        </p>
        {sentence !== undefined && <p className="lcars-routines__sentence">{sentence}</p>}
        {!readable && <p className="lcars-autopilot-section__note">The loops of this routine cannot be drawn; its actions are listed in order.</p>}
        {working?.length === 0 && <p className="lcars-autopilot-section__note">No ship is on this routine.</p>}
        <div className="lcars-routine" role="group" aria-label="Routine">
          {list(nodes)}
          <p className="lcars-routine__end">
            <span aria-hidden="true">■ </span>End of the cycle: the ship goes back to the planner
          </p>
        </div>
        <p className="lcars-autopilot-section__note">
          A block on a step is a ship that is on it now; red is a ship that keeps failing there. Orbit, dock, refuelling and cooldowns are not
          steps: each action does them by itself.
        </p>
      </div>
      {shown && (
        <section className="lcars-routines__card" aria-label="Step">
          <h3 className="lcars-routines__card-title">{routineStepWords(shown)}</h3>
          <p className="lcars-routines__facts">Step {shown.number}</p>
          {byItselfWords(shown.action) !== undefined && <p className="lcars-routines__sentence">{byItselfWords(shown.action)}</p>}
          <dl className="lcars-routines__lines">
            <dt>Action</dt>
            <dd>{actionWords(shown.action)}</dd>
            <dt>Place</dt>
            <dd>{shown.place === null ? "—" : placeWords(shown.place)}</dd>
            <dt>Phase name</dt>
            <dd className="lcars-routines__stored">{shown.name}</dd>
          </dl>
          <p className="lcars-routines__facts">On this step now · {tasks ? on(shown).length : "—"}</p>
          {tasks && on(shown).length === 0 && <p className="lcars-autopilot-section__note">No ship is on this step.</p>}
          <ul className="lcars-routines__ons">
            {on(shown).map((t) => (
              <ShipOnStep key={t.shipSymbol} ship={ships?.find((s) => s.symbol === t.shipSymbol)} task={t} step={shown} nodes={nodes} pause={pauseWords(snapshot, t)} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/**
 * `#/autopilot/routines` (meta#630), reading only: the routines the service has, as it reports them, and which ships are
 * on which step. Its reads run only while it shows. `named` is the kind a link asked for.
 */
export function RoutinesTab({ named }: { named?: string | undefined }) {
  const routines = useRoutinesQuery();
  const tasksRead = useShipTaskListQuery();
  const earnings = useRouteEarningsQuery(NET_WINDOW);
  const [picked, setPicked] = useState(named ?? null);

  // A failed read keeps old data, which is not shown.
  const tasks = tasksRead.status === "success" ? (tasksRead.data ?? undefined) : undefined;
  const money = earnings.status === "success" ? earnings.data : undefined;

  return (
    <div className="lcars-routines">
      <QueryState query={routines} notConfigured="The service has no routines read yet">
        {(list) => {
          const shown = list.find((r) => r.kind === picked) ?? list[0];
          if (!shown) return <p className="lcars-autopilot-section__note">The service reports no routine.</p>;
          return (
            <>
              <div className="lcars-routines__list">
                <ul aria-label="Routines">
                  {list.map((r) => (
                    <li key={r.kind}>
                      <button type="button" className="lcars-routines__row" aria-pressed={r === shown} onClick={() => { setPicked(r.kind); }}>
                        <KindDot kind={r.kind} />
                        <span className="lcars-routines__name">
                          <b>{workKindLabel(r.kind)}</b>
                          <span className="lcars-routines__sentence">{routineSentence(r.kind)}</span>
                        </span>
                        <span className="lcars-routines__numbers">
                          <b>{netWords(netOf(money, r.kind))}</b>
                          <span>
                            {count(tasks ? onRoutine(tasks, r.kind).length : null, "ship")} · {count(stepsOf(nodesOf(r).nodes).length, "step")}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {tasksRead.status === "success" && tasksRead.data === null && (
                  <p className="lcars-autopilot-section__note">This deployment has no fleet scheduler: no ship is on a routine.</p>
                )}
                {tasksRead.status !== "success" && (
                  <p className="lcars-autopilot-section__note">Which ships are on which step is not known: the task read has not answered.</p>
                )}
                <p className="lcars-autopilot-section__note">
                  A routine is what a ship does in one cycle of a kind of work. Reading only: a routine cannot be changed here. The money is the
                  net of that kind of work over 6 h.
                </p>
              </div>
              <RoutineView key={shown.kind} routine={shown} tasks={tasks} net={netOf(money, shown.kind)} />
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
