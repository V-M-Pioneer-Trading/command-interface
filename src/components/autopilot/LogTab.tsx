import { useState } from "react";
import { EVENT_LOG_LIMIT, useAutopilotEventsQuery } from "../../hooks/queries";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { EventFeed } from "./EventFeed";
import type { EventRun } from "./eventLine";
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
  // The opened lines, as event ids: a line is open while any event of its run is here. A run grows at the top and loses
  // its oldest events at the bottom on every read, so no id of a run (and no key) is stable but its opened event, which
  // stays in the window until 200 newer events have come.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggle = (run: EventRun, wasOpen: boolean) => {
    setOpened((current) => {
      const next = new Set(current);
      if (wasOpen) run.ids.forEach((id) => next.delete(id));
      else next.add(run.newest.id);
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
