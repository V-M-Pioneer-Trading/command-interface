import { useEffect, useRef, useState } from "react";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { handLocked } from "../../hooks/handLock";
import { useAutopilotStatusQuery, useShipsQuery, useShipTaskReads } from "../../hooks/queries";
import { shipHref } from "../../routing/route";
import { PillButton } from "../common/PillButton";
import { BACK_LABEL, TAKE_LABEL } from "../ship/ManualControlButton";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { StatusPill } from "../common/StatusPill";
import { CourseDialog } from "./CourseDialog";
import { ReplanDialog } from "./ReplanDialog";
import { KindDot } from "./KindDot";
import { pauseWords } from "./pauseWords";
import { BUSY_REASON, useFleetBatch } from "./useFleetBatch";
import type { Ship } from "../../api/agentService";
import { ALL, collator, countOf, fleetView, pinnedKindOf, pinWords, workKindLabel, type Chosen, type Gauge } from "./fleetView";
import "./FleetSection.css";

/**
 * The systems the set-course dialog offers: those of the ticked ships that may be acted on by hand. Most ships that can
 * fly (not in transit) first, then most ships of any state, then by symbol, so the dialog opens on a system whose ships
 * can go and one with all ships in transit comes last (meta#295). Decided once, at the press.
 */
function courseSystemsOf(candidates: readonly Ship[]): string[] {
  const counts = new Map<string, { flying: number; all: number }>();
  for (const s of candidates) {
    const c = counts.get(s.nav.systemSymbol) ?? { flying: 0, all: 0 };
    c.all += 1;
    if (s.nav.status !== "IN_TRANSIT") c.flying += 1;
    counts.set(s.nav.systemSymbol, c);
  }
  return [...counts]
    .sort((a, b) => b[1].flying - a[1].flying || b[1].all - a[1].all || collator.compare(a[0], b[0]))
    .map(([system]) => system);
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

/**
 * `#/fleet`: every ship, by kind of work and system; read only. `waypoint` (`#/fleet/<waypoint>`, from the System map's
 * crowd list) opens it filtered to the ships docked or in orbit there; the filter row then shows that waypoint with an
 * All block to clear it.
 */
export function FleetSection({ waypoint = ALL }: { waypoint?: string }) {
  const shipsQuery = useShipsQuery();
  const ships = shipsQuery.data;
  const tasks = useShipTaskReads(ships);
  const [chosen, setChosen] = useState<Chosen>({ kind: ALL, system: ALL, waypoint });
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const operator = useOperator();
  const { data: snapshot } = useAutopilotStatusQuery();
  const batch = useFleetBatch();
  const headerTick = useRef<HTMLInputElement>(null);
  /** The systems of the open set-course dialog, frozen when "Set course…" was pressed; null while it is closed. */
  const [courseSystems, setCourseSystems] = useState<readonly string[] | null>(null);
  /** The ships of the open replan dialog, frozen when "Replan these…" was pressed; null while it is closed. */
  const [replanShips, setReplanShips] = useState<readonly string[] | null>(null);

  const view = fleetView(ships ?? [], tasks, chosen);

  // Ticks live here and only ever name a shown ship: a tick that dropped out of the list (a filter, a refresh, a take
  // that moved the ship out of the kind filter) is dropped for good and does not return when the filter clears.
  // Adjusting state while rendering is React's pattern for state derived from other state.
  const shown = new Set(view.rows.map((r) => r.symbol));
  if ([...ticked].some((symbol) => !shown.has(symbol))) {
    setTicked(new Set([...ticked].filter((symbol) => shown.has(symbol))));
  }
  const tickedRows = view.rows.filter((r) => ticked.has(r.symbol));
  const takeShips = tickedRows.filter((r) => tasks.get(r.symbol) !== undefined && tasks.get(r.symbol)?.manual !== true);
  const backShips = tickedRows.filter((r) => tasks.get(r.symbol)?.manual === true);
  const courseShips = tickedRows.filter((r) => !handLocked(snapshot, tasks.get(r.symbol)));
  // On autopilot: a task read that is not manual, or no row (not manual). An unanswered read is neither.
  const replanRows = tickedRows.filter((r) => tasks.get(r.symbol) !== undefined && tasks.get(r.symbol)?.manual !== true);
  // From the stored pin of the frozen ships, not from the ticked rows: a ship that left the filter while the dialog is open is still pinned.
  const pinnedSet = new Set((replanShips ?? []).filter((symbol) => pinnedKindOf(tasks.get(symbol)) !== null));
  const allTicked = view.rows.length > 0 && tickedRows.length === view.rows.length;
  useEffect(() => {
    if (headerTick.current) headerTick.current.indeterminate = tickedRows.length > 0 && !allTicked;
  });
  const toggle = (symbol: string) => {
    setTicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(symbol)) next.add(symbol);
      return next;
    });
  };
  const courseSet = new Set(courseShips.map((r) => r.symbol));
  const courseCandidates = (ships ?? []).filter((s) => courseSet.has(s.symbol));
  const blockedReason = gateReason(operator, SCOPE_FLEET_CONTROL) ?? (batch.running ? BUSY_REASON : undefined);
  // `chosen` is what the operator picked and is never rewritten by data: a kind or system with no ship left is shown
  // as All (`view.kind`, `view.system`, `view.waypoint`), and the pick applies again when ships of it return, unless the operator
  // clicks the shown All: every filter is `reclickable`, so that click reaches `setChosen` and clears the pick.

  return (
    <div className="lcars-fleet">
      <QueryState query={shipsQuery}>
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
                    <span key={k.value} className={`lcars-fleet__seg lcars-fleet__seg--${k.value}`} style={{ flex: `${String(k.count)} 0 0` }} />
                  ))}
                </div>
                <ul className="lcars-fleet__legend">
                  {view.kinds.map((k) => (
                    <li key={k.value} className="lcars-fleet__legend-item">
                      <KindDot kind={k.value} />
                      {workKindLabel(k.value)} <b>{k.count}</b>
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
                    reclickable
                    onChange={(kind) => { setChosen((c) => ({ ...c, kind })); }}
                    labelOf={(kind) =>
                      kind === ALL ? (
                        `All ${String(view.total)}`
                      ) : (
                        <>
                          <KindDot kind={kind} />
                          {`${workKindLabel(kind)} ${String(countOf(view.kinds, kind))}`}
                        </>
                      )
                    }
                  />
                  <JoinedButtons
                    label="System"
                    accent="lavender"
                    options={[ALL, ...view.systems.map((s) => s.value)]}
                    value={view.system}
                    reclickable
                    onChange={(system) => { setChosen((c) => ({ ...c, system })); }}
                    labelOf={(system) =>
                      system === ALL
                        ? "All systems"
                        : `${system} ${String(countOf(view.systems, system))}`
                    }
                  />
                  {view.waypoint !== ALL && (
                    <JoinedButtons
                      label="Waypoint"
                      accent="tan"
                      options={[ALL, view.waypoint]}
                      value={view.waypoint}
                      reclickable
                      onChange={(next) => { setChosen((c) => ({ ...c, waypoint: next })); }}
                      labelOf={(wp) => (wp === ALL ? "All waypoints" : `${wp} ${String(view.waypointShips)}`)}
                    />
                  )}
                </div>
                {tickedRows.length > 0 && (
                  <section className="lcars-fleet__actions" aria-label="Fleet actions">
                    <span className="lcars-fleet__actions-count">{tickedRows.length} ticked</span>
                    {takeShips.length > 0 && (
                      <PillButton
                        accent="tan"
                        disabled={blockedReason !== undefined}
                        title={blockedReason}
                        onClick={() => { batch.run({ kind: "take", ships: takeShips.map((r) => ({ symbol: r.symbol })) }); }}
                      >
                        {TAKE_LABEL} ({takeShips.length})
                      </PillButton>
                    )}
                    {backShips.length > 0 && (
                      <PillButton
                        accent="tan"
                        disabled={blockedReason !== undefined}
                        title={blockedReason}
                        onClick={() => { batch.run({ kind: "back", ships: backShips.map((r) => ({ symbol: r.symbol })) }); }}
                      >
                        {BACK_LABEL} ({backShips.length})
                      </PillButton>
                    )}
                    {courseShips.length > 0 && (
                      <PillButton
                        accent="blue"
                        disabled={blockedReason !== undefined}
                        title={blockedReason}
                        onClick={() => {
                          const systems = courseSystemsOf(courseCandidates);
                          if (systems.length > 0) setCourseSystems(systems);
                        }}
                      >
                        Set course… ({courseShips.length})
                      </PillButton>
                    )}
                    {replanRows.length > 0 && (
                      <PillButton
                        accent="blue"
                        // Opening the dialog changes nothing, and its Evaluate is a public read (meta#199): only a running batch closes it. Apply carries the scope reason.
                        disabled={batch.running}
                        title={batch.running ? BUSY_REASON : undefined}
                        onClick={() => { setReplanShips(replanRows.map((r) => r.symbol)); }}
                      >
                        Replan these… ({replanRows.length})
                      </PillButton>
                    )}
                    {batch.result && (
                      <span className="lcars-fleet__actions-result" role="status">
                        {batch.result.done} done, {batch.result.failed.length} failed
                      </span>
                    )}
                  </section>
                )}
                {courseSystems !== null && (
                  <CourseDialog
                    systems={courseSystems}
                    ships={courseCandidates}
                    blockedReason={blockedReason}
                    onConfirm={(waypoint, symbols) => { batch.run({ kind: "course", ships: symbols.map((symbol) => ({ symbol })), waypoint }); }}
                    onClose={() => { setCourseSystems(null); }}
                  />
                )}
                {replanShips !== null && (
                  <ReplanDialog
                    symbols={replanShips}
                    pinned={pinnedSet}
                    blockedReason={blockedReason}
                    onApply={(pinKind, symbols) => {
                      batch.run(pinKind === null ? { kind: "unpin", ships: symbols.map((symbol) => ({ symbol })) } : { kind: "pin", ships: symbols.map((symbol) => ({ symbol })), pinKind });
                    }}
                    onClose={() => { setReplanShips(null); }}
                  />
                )}
                {view.rows.length === 0 ? (
                  <p className="lcars-fleet__empty">
                    {view.waypoint !== ALL && view.waypointShips === 0 ? `No ships at ${view.waypoint}` : "No ships match"}
                  </p>
                ) : (
                  <table className="lcars-fleet__table">
                    <thead>
                      <tr>
                        <th scope="col" className="lcars-fleet__tick">
                          <input
                            ref={headerTick}
                            type="checkbox"
                            aria-label="Select all shown ships"
                            checked={allTicked}
                            onChange={() => { setTicked(allTicked ? new Set() : new Set(view.rows.map((r) => r.symbol))); }}
                          />
                        </th>
                        <th scope="col">Ship</th>
                        <th scope="col">Where</th>
                        <th scope="col">Status</th>
                        <th scope="col">Task · phase</th>
                        <th scope="col">Fuel</th>
                        <th scope="col">Cargo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.rows.map((row) => {
                        const pause = pauseWords(snapshot, tasks.get(row.symbol));
                        return (
                        <tr key={row.symbol}>
                          <td className="lcars-fleet__tick">
                            <input
                              type="checkbox"
                              aria-label={`Select ${row.symbol}`}
                              checked={ticked.has(row.symbol)}
                              onChange={() => { toggle(row.symbol); }}
                            />
                          </td>
                          <td>
                            <a className="lcars-fleet__ship" href={shipHref(row.symbol)}>{row.symbol}</a>
                          </td>
                          <td className="lcars-fleet__where">{row.where}</td>
                          <td><StatusPill status={row.status} /></td>
                          <td className="lcars-fleet__task">
                            <KindDot kind={row.kind} />
                            {workKindLabel(row.kind)}
                            <span className="lcars-fleet__phase">· {row.phase ?? "—"}</span>
                            {pause !== null && <span className="lcars-fleet__pause">{pause}</span>}
                            {row.pinnedKind !== null && (
                              <span className="lcars-fleet__pin">{pinWords(row.pinnedKind, row.kind === "manual", row.unable)}</span>
                            )}
                          </td>
                          <td><GaugeCell gauge={row.fuel} name="fuel" /></td>
                          <td><GaugeCell gauge={row.cargo} name="cargo" /></td>
                        </tr>
                        );
                      })}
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
