import { waypointSpriteId } from "./sprites/registry";
import { roleBadgeId, shipSpriteId, traitBadgeId } from "./sprites/ships";

/**
 * Which sprites a map draws: one per waypoint, a badge per trait, one per ship frame and livery, one per role. Which sprites these
 * are depends on what is on the map, never on where it is, so a caller memoises on its waypoints and ships and does
 * not recompute per animation frame.
 */
export function mapSpriteIds(
  nodes: readonly {
    symbol: string;
    type: string;
    waypoint: { traits: readonly { symbol: string }[]; isUnderConstruction?: boolean | undefined };
  }[],
  ships: readonly { symbol: string; frame: { symbol: string }; registration: { role: string } }[],
): string[] {
  const ids = new Set<string>();
  for (const node of nodes) {
    ids.add(waypointSpriteId(node.symbol, node.type));
    for (const trait of node.waypoint.traits) {
      const id = traitBadgeId(trait.symbol);
      if (id) ids.add(id);
    }
    if (node.waypoint.isUnderConstruction) {
      const id = traitBadgeId("UNDER_CONSTRUCTION");
      if (id) ids.add(id);
    }
  }
  for (const ship of ships) {
    ids.add(shipSpriteId(ship.frame.symbol, ship.symbol));
    const badge = roleBadgeId(ship.registration.role);
    if (badge) ids.add(badge);
  }
  return [...ids];
}
