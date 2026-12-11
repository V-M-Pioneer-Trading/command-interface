import { useState } from "react";
import { EVENT_LOG_LIMIT, useAutopilotEventsQuery } from "../../hooks/queries";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { EventFeed } from "./EventFeed";
import { openedEntry, type EventRun, type Opened } from "./eventLine";
import "./LogTab.css";

/** The filter's "no filter" choice; an event type is never this. */
const ALL = "all";

/**
 * The Log tab: the newest events, newest first as the API sends them, filtered by event type. The read lives here
 * only, so the other tabs do not poll 200 rows.
 */
export function LogTab() {
  const events = useAutopilotEventsQuery();
  // What the operator picked, never rewritten by data: a type that no longer occurs is shown as All, and applies
  // again when it returns.
  const [chosen, setChosen] = useState<string>(ALL);
  // The opened lines, as event id → run signature (`eventLine.openedIds`): a run changes its events on every read, so a
  // line is found again by its event while that is in the window, then by its type and summary.
  const [opened, setOpened] = useState<Opened>(new Map());
  const toggle = (run: EventRun, keptBy: string[]) => {
    setOpened((current) => {
      const next = new Map(current);
      if (keptBy.length > 0) keptBy.forEach((id) => next.delete(id));
      else next.set(...openedEntry(run));
      return next;
    });
  };

  return (
    <Panel title="Events" accent="blue" className="lcars-autopilot-log">
      <QueryState query={events} empty="Events are unavailable.">
        {(all) => {
          const types = [...new Set(all.map((e) => e.type))].sort();
          const filter = types.includes(chosen) ? chosen : ALL;
          const shown = filter === ALL ? all : all.filter((e) => e.type === filter);
          return (
            <>
              <div className="lcars-autopilot-log__filter">
                <JoinedButtons
                  label="Event type"
                  accent="blue"
                  loose
                  options={[ALL, ...types]}
                  value={filter}
                  labelOf={(type) => (type === ALL ? "All" : type)}
                  onChange={setChosen}
                />
                {all.length >= EVENT_LOG_LIMIT && (
                  <span className="lcars-autopilot-section__note">The newest {EVENT_LOG_LIMIT} events</span>
                )}
              </div>
              <EventFeed events={shown} opened={opened} onToggle={toggle} />
            </>
          );
        }}
      </QueryState>
    </Panel>
  );
}
