import { useState } from "react";
import { EVENT_LOG_LIMIT, useAutopilotEventsQuery } from "../../hooks/queries";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { EventFeed } from "./EventFeed";
import { openedEntry, type EventRun, type Opened } from "./eventLine";
import { EVENT_GROUP_LABEL, eventGroupOf, groupCounts, type EventGroup } from "./eventGroups";
import "./LogTab.css";

/** The filter's "no filter" choice; an event group is never this. */
const ALL = "all";

/**
 * The Log tab: the newest events, newest first as the API sends them, filtered by event group. The read lives here
 * only, so the other tabs do not poll 200 rows.
 */
export function LogTab() {
  const events = useAutopilotEventsQuery();
  // What the operator picked, never rewritten by data: a group whose pill is drawn stays chosen even with no
  // events; only Other, drawn only with events, is shown as All while it has none, and applies again when they return.
  const [chosen, setChosen] = useState<EventGroup | typeof ALL>(ALL);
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
          const counts = groupCounts(all);
          const filter = chosen === ALL || counts.some((g) => g.group === chosen) ? chosen : ALL;
          const shown = filter === ALL ? all : all.filter((e) => eventGroupOf(e.type) === filter);
          return (
            <>
              <div className="lcars-autopilot-log__filter">
                <JoinedButtons
                  label="Event group"
                  accent="blue"
                  loose
                  options={[ALL, ...counts.map((g) => g.group)]}
                  value={filter}
                  labelOf={(g) => (g === ALL ? `All ${String(all.length)}` : `${EVENT_GROUP_LABEL[g]} ${String(counts.find((c) => c.group === g)?.count ?? 0)}`)}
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
