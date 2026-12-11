import type { EventLogEntry } from "../../api/automationService";
import { formatEventTime, typeInWords } from "../../utils/eventLog";
import { Disclosure } from "../common/Disclosure";
import { groupEvents, type EventRun } from "./eventLine";
import "./EventFeed.css";

/**
 * One line per run of equal consecutive events (`groupEvents`): time (first – last for a run), the type in words, the
 * count of a run, a short summary. A click opens the newest event's whole detail. What is open is the caller's: a set of
 * event ids, and a run is open while any of its events is in it.
 */
export function EventFeed({
  events,
  opened,
  onToggle,
}: {
  events: EventLogEntry[] | undefined;
  opened: ReadonlySet<string>;
  onToggle: (run: EventRun, wasOpen: boolean) => void;
}) {
  if (!events || events.length === 0) {
    return <div className="lcars-event-feed__empty">No events yet</div>;
  }

  return (
    <ul className="lcars-event-feed">
      {groupEvents(events).map((run) => {
        const open = run.ids.some((id) => opened.has(id));
        return (
          <li key={run.key} className="lcars-event-feed__row">
            <Disclosure
              detail={run.newest.detail}
              open={open}
              onToggle={() => { onToggle(run, open); }}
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
