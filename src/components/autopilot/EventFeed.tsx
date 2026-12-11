import type { EventLogEntry } from "../../api/automationService";
import { formatEventTime, typeInWords } from "../../utils/eventLog";
import { Disclosure } from "../common/Disclosure";
import { groupEvents, openedIds, type EventRun, type Opened } from "./eventLine";
import "./EventFeed.css";

/**
 * One line per run of equal consecutive events (`groupEvents`): time (first – last for a run), the type in words, the
 * count of a run, a short summary. A click opens the newest event's whole detail. What is open is the caller's (`Opened`);
 * `onToggle` gets the opened ids that keep the run open, none when it is closed.
 */
export function EventFeed({
  events,
  opened,
  onToggle,
}: {
  events: EventLogEntry[] | undefined;
  opened: Opened;
  onToggle: (run: EventRun, keptBy: string[]) => void;
}) {
  if (!events || events.length === 0) {
    return <div className="lcars-event-feed__empty">No events yet</div>;
  }

  const runs = groupEvents(events);
  const kept = openedIds(runs, opened);
  return (
    <ul className="lcars-event-feed">
      {runs.map((run) => {
        const keptBy = kept.get(run) ?? [];
        const open = keptBy.length > 0;
        return (
          <li key={run.key} className="lcars-event-feed__row">
            <Disclosure
              heading={run.type}
              detail={run.newest.detail}
              open={open}
              onToggle={() => { onToggle(run, keptBy); }}
              label={
                <>
                  <span className="lcars-event-feed__time">
                    {run.count > 1
                      ? `${formatEventTime(run.firstAt)} – ${formatEventTime(run.lastAt)}`
                      : formatEventTime(run.lastAt)}
                  </span>
                  <span className="lcars-event-feed__type">{typeInWords(run.type)}</span>
                  {run.count > 1 && <span className="lcars-event-feed__count">×{run.count}</span>}
                  {run.summary && <span className="lcars-event-feed__summary">{run.summary}</span>}
                </>
              }
            />
          </li>
        );
      })}
    </ul>
  );
}
