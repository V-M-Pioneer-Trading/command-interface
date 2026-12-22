# Command interface

The operator dashboard: what an operator sees of the fleet, the systems and the autopilot, and the controls that act on them. Terms shared with the backends are in `../meta/GLOSSARY-MAP.md`.

## Language

**Overview map**:
The one map of the dashboard, at two levels: the galaxy (the known systems and the gates between them) and one system at a time. A page load opens it on the system with the most ships or on the system a link names; from then on the address says which level is shown. Nothing on it leads to another page; a click picks.
_Avoid_: System map, System section

**Galaxy level**:
The Overview map above the system level: the known systems as points, the home system ringed, a gate connection as a dashed line, a system that is not charted dim. A click on a charted system opens it; a system that is not charted cannot be opened.
_Avoid_: sector map, universe view

**Pick**:
The one ship or waypoint chosen on the Overview map, shown in the right panel. A waypoint chosen while a ship is picked plots that ship's course instead of replacing the pick; nothing is sent until "Fly there".
_Avoid_: selection, focus, target

**Place**:
A waypoint as the map shows it, with the ships docked or in orbit there. A ship under way has no place.
_Avoid_: location, spot, station (a waypoint type)

**Crowd**:
A place with more than three ships. The map draws a crowd as counts per kind of work when zoomed out and as rings of numbered ships when zoomed in.
_Avoid_: cluster, pile, stack, group

**Kind of work**:
What a ship is doing as the autopilot's task read says it: mining, contract, scout, no task, or task unknown.
_Avoid_: role (the ship's registration role), job (a Work tool job), type

**Event group**:
One of the fixed headings the autopilot Log sorts its events under: Lifecycle, Planner, Ships, Problems, and Other for every event no heading names. An event is in exactly one group; a planner decision about one ship is Planner, not Ships. Problems holds the events that report an error; an anomaly is an open problem, not an event, and never appears in the Log.
_Avoid_: kind, category, event type (the one name an event carries)

**Purchase hold**:
Buy and Confirm stay shut at every yard after a ship purchase got no clear answer (a 5xx, a timeout, no answer at all), because the purchase may still land at the game after the balance was read. It lifts only once a reconcile of our stored copy has settled well after the failure, and the balance has been read again; a refused purchase (4xx) sets none. It outlives a reload of the tab, not the tab itself.
_Avoid_: block, lock, "a purchase under way" (the in-flight state before any answer)

**Job**:
One thing a ship can do with its own equipment where it is, as the Work tool lists it: Mine, Survey, Siphon, Refine, Scan, Chart, Negotiate. Every ship has all seven; a job is ready, cooling down, or held by its first unmet condition, and its conditions are the ones the dashboard checks before the action, never more. A job may have several buttons (Scan has three); each button is one action.
_Avoid_: action (one service call), task (the autopilot's), kind of work, tool (Fly, Work, Cargo, Parts)
