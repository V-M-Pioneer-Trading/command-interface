# Command interface

The operator dashboard: what an operator sees of the fleet, the systems and the autopilot, and the controls that act on them. Terms shared with the backends are in `../meta/GLOSSARY-MAP.md`.

## Language

**Place**:
A waypoint as the map shows it, with the ships docked or in orbit there. A ship under way has no place.
_Avoid_: location, spot, station (a waypoint type)

**Crowd**:
A place with more than three ships. The map draws a crowd as counts per kind of work when zoomed out and as rings of numbered ships when zoomed in.
_Avoid_: cluster, pile, stack, group

**Kind of work**:
What a ship is doing as the autopilot's task read says it: mining, contract, scout, no task, or task unknown.
_Avoid_: role (the ship's registration role), job, type
