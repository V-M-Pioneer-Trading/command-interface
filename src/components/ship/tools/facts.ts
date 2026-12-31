import {
  useAgentQuery,
  useContractsQuery,
  useKnownSystemsQuery,
  useMarketQuery,
  useStoredShipyardQuery,
  useStoredSystemWaypointsQuery,
  useSystemWaypointsQuery,
} from "../../../hooks/queries";
import type { Ship } from "../../../api/agentService";
import type { Contract } from "../../../api/agentService";
import type { Market } from "../../../api/marketService";
import type { Shipyard, SystemWaypointsResponse, Waypoint } from "../../../api/navigationService";
import type { QueryStateSource } from "../../common/QueryState";
import { jumpDrawn, warpDrawn } from "../leaveSystem";
import { useConstructionSites, type ConstructionView } from "../../../hooks/useConstructionSites";
import { systemTypeOf } from "../../../map/sprites/stars";

const NO_WAYPOINTS: readonly Waypoint[] = [];

/**
 * What the tools of the Ship screen know about the ship, read ONCE for the screen: every per-ship read lives in
 * `useShipFacts`, whichever tool shows, so opening or switching a tool never changes the set of requests. `ShipFacts`
 * only grows: a later part adds a field, it does not move one. The one exception is the Cargo tool's "elsewhere" line:
 * a read that only a pick inside that tool causes (stored markets, no token), so it cannot change the set on open.
 */
export interface ShipFacts {
  ship: Ship;
  /** Every ship of ours (the fleet read). */
  ships: readonly Ship[];
  /** The system's waypoint list read, as the query answered it (the Market and Cargo tools read it through `QueryState`). */
  waypointsQuery: QueryStateSource<SystemWaypointsResponse>;
  waypointData: SystemWaypointsResponse | undefined;
  /** The stored row of the ship's waypoint; for a ship under way that is its destination. */
  here: Waypoint | undefined;
  /** "pending" / "failed" = the waypoint list has not answered: not "no market". */
  hasMarketplace: "pending" | "failed" | boolean;
  /** The system's waypoints as to draw, and the construction sites among them (stored reads only, meta#521). */
  construction: ConstructionView;
  /** Docked at a waypoint the answered list says has a marketplace. */
  atMarket: boolean;
  marketQuery: QueryStateSource<Market>;
  shipyard: "unknown" | "yes" | "no";
  yard: Shipyard | undefined;
  contracts: Contract[] | undefined;
  credits: number | undefined;
  /** The other ships at the ship's waypoint (none for a ship under way). */
  sharing: Ship[];
  /** The ship's system's type, from the known-systems list; `undefined` while that is not read. */
  systemType: string | null | undefined;
  /** The destination picked on the Fly map (the course, drawn and not sent), or null. Held by `ShipScreen`, so the Fly row can say it while another tool shows. */
  destination: string | null;
}

/** The ship's reads, with today's conditions. Called once, by `ShipScreen`. */
export function useShipFacts(ship: Ship, ships: readonly Ship[], destination: string | null): ShipFacts {
  const waypointsQuery = useSystemWaypointsQuery(ship.nav.systemSymbol);
  const waypointData = waypointsQuery.data;
  const { data: contracts } = useContractsQuery();
  const { data: agent } = useAgentQuery();

  const status = ship.nav.status;
  const docked = status === "DOCKED";
  const inTransit = status === "IN_TRANSIT";
  const here = waypointData?.data.find((w) => w.symbol === ship.nav.waypointSymbol);
  // "pending" / "failed" = the waypoint list has not answered: not "no market", which is a fact only an answered list
  // can state. A list already on screen stays answered when a later poll fails.
  const hasMarketplace =
    waypointData === undefined
      ? waypointsQuery.isError ? "failed" : "pending"
      : !!here?.traits.some((t) => t.symbol === "MARKETPLACE");
  const atMarket = docked && hasMarketplace === true;
  const construction = useConstructionSites(waypointData?.data ?? NO_WAYPOINTS);
  const marketQuery = useMarketQuery(ship.nav.waypointSymbol, { enabled: atMarket });

  // The yard's fee for outfitting: stored data only, read for a ship that is not under way at a waypoint known to have a shipyard.
  const shipyard = waypointData === undefined ? "unknown" : here?.traits.some((t) => t.symbol === "SHIPYARD") === true ? "yes" : "no";
  const { data: yard } = useStoredShipyardQuery(ship.nav.waypointSymbol, { enabled: !inTransit && shipyard === "yes" });

  // Reads of controls that sit in one tool but were mounted under every hash before the tools: Negotiate's stored
  // waypoints (the contracts read above is its other one) and Jump/Warp's known systems (a ship in orbit that can leave).
  useStoredSystemWaypointsQuery(ship.nav.systemSymbol);
  const known = useKnownSystemsQuery({ enabled: status === "IN_ORBIT" && (jumpDrawn(ship) || warpDrawn(ship)) });
  // The Fly map's star: a list the app has read already is used, none is asked for it (meta#591).
  const systemType = systemTypeOf(known.data?.data, ship.nav.systemSymbol);

  // A ship under way carries its destination in `nav.waypointSymbol`: only ships that are not under way are "here".
  const sharing = inTransit
    ? []
    : ships.filter((s) => s.symbol !== ship.symbol && s.nav.status !== "IN_TRANSIT" && s.nav.waypointSymbol === ship.nav.waypointSymbol);

  return { ship, ships, waypointsQuery, waypointData, here, hasMarketplace, construction, atMarket, marketQuery, shipyard, yard, contracts, credits: agent?.credits, sharing, destination, systemType };
}
