import { useState } from "react";
import { useCountdown } from "../../../hooks/useCountdown";
import { formatCountdown } from "../../../utils/spaceTraders";
import { Panel } from "../../common/Panel";
import { PillButton } from "../../common/PillButton";
import { RefineBar } from "../../shipDetail/RefineBar";
import { SurveyList } from "../../shipDetail/SurveyList";
import type { ShipFacts } from "./facts";
import type { ToolProps, ToolRow } from "./types";
import type { Job, JobId, Work } from "./useWork";

/**
 * Work row. Never dim (meta#398): all seven jobs are listed, so the tool always opens and its card holds the fixes. The
 * subtitle says which jobs are possible here, or why none is.
 */
// eslint-disable-next-line react-refresh/only-export-components -- the tool seam: a tool's pure `row` sits beside its `Middle`, and only dev hot reload cares
export function row(_facts: ShipFacts, { jobs, possible }: Work): ToolRow {
  if (possible.length > 0) return { subtitle: `${String(possible.length)} possible here: ${possible.map((j) => j.phrase).join(", ")}` };
  return { subtitle: `none possible here: ${jobs[0]?.reason ?? "nothing to do"}` };
}

/** "Ready", "Cooling down 0:42" (this leaf alone re-renders each second) or the first unmet condition. */
function JobStatus({ job, cooldownEnds }: { job: Job; cooldownEnds: string | null | undefined }) {
  if (job.state === "ready") return <span className="lcars-work__status is-ready">Ready</span>;
  if (job.state === "cooling") return <Cooling expiration={cooldownEnds} />;
  return <span className="lcars-work__status">{job.reason}</span>;
}

function Cooling({ expiration }: { expiration: string | null | undefined }) {
  const remaining = useCountdown(expiration);
  return <span className="lcars-work__status is-cooling">Cooling down {formatCountdown(remaining)}</span>;
}

function Conditions({ job, work }: { job: Job; work: Work }) {
  return (
    <ul className="lcars-work__conditions" aria-label={`${job.label} conditions`}>
      {job.conditions.map((c) => {
        const fix = c.met || c.fix === undefined ? undefined : work.fixFor(c.fix);
        return (
          <li key={c.reason} className={c.met ? "is-met" : "is-unmet"}>
            <span className="lcars-work__mark" aria-hidden="true">{c.met ? "✓" : "✗"}</span>
            <span>{c.met ? c.label : c.reason}</span>
            <span className="lcars-work__sr">{c.met ? " (met)" : " (not met)"}</span>
            {fix !== undefined && (
              <PillButton accent="lavender" disabled={fix.disabled !== undefined} title={fix.disabled} onClick={fix.run}>
                {fix.label}
              </PillButton>
            )}
            {!c.met && c.fix === "course" && work.nearestFaction === null && <span className="lcars-work__none">none known</span>}
          </li>
        );
      })}
    </ul>
  );
}

const SCANS = [
  { kind: "scanSystems", label: "Scan systems" },
  { kind: "scanWaypoints", label: "Scan waypoints" },
  { kind: "scanShips", label: "Scan ships" },
] as const;

/** The job's own buttons and, under each, the last result. */
function Do({ job, work, props }: { job: Job; work: Work; props: ToolProps }) {
  const { act, pending, surveys } = props.actions;
  const off = job.reason !== undefined;
  const result = (key: string) => {
    const text = work.results[key];
    return text === undefined ? null : <p className="lcars-work__result">{text}</p>;
  };
  const button = (label: string, kind: Parameters<typeof act>[0]) => (
    <PillButton accent="violet" disabled={off} title={job.reason} onClick={() => { act(kind); }}>
      {label}
    </PillButton>
  );
  switch (job.id) {
    case "mine":
      return (
        <>
          {button("Extract", { kind: "extract" })}
          <SurveyList surveys={surveys} disabled={off} reason={job.reason} onExtract={(survey) => { act({ kind: "extractWithSurvey", survey }); }} />
          {result("extract")}
        </>
      );
    case "survey":
      return <>{button("Survey", { kind: "survey" })}{result("survey")}</>;
    case "siphon":
      return <>{button("Siphon", { kind: "siphon" })}{result("siphon")}</>;
    case "refine":
      return (
        <>
          <RefineBar reason={job.reason} onRefine={(produce) => { act({ kind: "refine", produce }); }} />
          {result("refine")}
        </>
      );
    case "scan":
      return (
        <>
          <div className="lcars-work__buttons">{SCANS.map((s) => <span key={s.kind}>{button(s.label, { kind: s.kind })}</span>)}</div>
          {SCANS.map((s) => <span key={s.kind}>{result(s.kind)}</span>)}
        </>
      );
    case "chart":
      return <>{button("Chart", { kind: "chart" })}{result("chart")}</>;
    case "negotiate":
      return <>{button(pending === "negotiate" ? "Negotiating..." : "Negotiate contract", { kind: "negotiate" })}{result("negotiate")}</>;
  }
}

/** The list of the seven jobs (each "Ready", "Cooling down m:ss" or its first unmet condition) and the card of the picked one. The pick starts on Mine and lives here: it resets on return. */
export function Middle(props: ToolProps) {
  const { work, facts } = props;
  const [picked, setPicked] = useState<JobId>("mine");
  const job = work.jobs.find((j) => j.id === picked) ?? work.jobs[0];
  const cooldownEnds = facts.ship.cooldown.expiration;
  return (
    <Panel title="Work" accent="orange" className="lcars-ship__bay">
      <div className="lcars-work">
        <ul className="lcars-work__list" aria-label="Jobs">
          {work.jobs.map((j) => (
            <li key={j.id}>
              <button
                type="button"
                className={`lcars-work__job${j.id === job?.id ? " is-chosen" : ""}`}
                aria-pressed={j.id === job?.id}
                onClick={() => { setPicked(j.id); }}
              >
                <span className="lcars-work__job-name">{j.label}</span>
                <JobStatus job={j} cooldownEnds={cooldownEnds} />
              </button>
            </li>
          ))}
        </ul>
        {job !== undefined && (
          <section className="lcars-work__card" aria-label={`${job.label} job`}>
            <h3 className="lcars-work__card-title">{job.label}</h3>
            <p>{job.blurb}</p>
            <Conditions job={job} work={work} />
            <Do job={job} work={work} props={props} />
          </section>
        )}
      </div>
    </Panel>
  );
}
