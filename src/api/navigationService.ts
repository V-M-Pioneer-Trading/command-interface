import { storedRead } from "./client";
import { config } from "./config";
import { bearer, serviceClient, unwrap, type AuthToken } from "./serviceClient";
import type { components, paths } from "../generated/navigation-service";

// Types keep the spec's schema names. Call sites import them from here.
type Schemas = components["schemas"];
export type KnownSystem = Schemas["KnownSystem"];
export type KnownSystemsResponse = Schemas["KnownSystemsResponse"];
export type Waypoint = Schemas["Waypoint"];
export type WaypointTrait = Schemas["WaypointTrait"];
export type SystemWaypointsResponse = Schemas["SystemWaypointsResponse"];
export type Market = Schemas["Market"];
export type MarketTradeGood = Schemas["MarketTradeGood"];
export type Shipyard = Schemas["Shipyard"];
export type ConstructionSite = Schemas["ConstructionSite"];
export type ConstructionSiteResponse = Schemas["ConstructionSiteResponse"];
export type GateRefreshResponse = Schemas["GateRefreshResponse"];

const client = serviceClient<paths>(config.navigationServiceUrl);

// Public: navigation-service serves from its SQLite cache for anyone, and a
// verified Clerk session extends that to a live fetch-and-store on a miss
// (auth-design.md decisions 2 and 3). The axis is who is asking, not which
// credential they carry — st-gateway supplies the game token upstream
// (decision 5), so a signed-in operator is all navigation-service needs.
//
// The token is optional, unlike the other services: the waypoint panel's own
// market lookup goes out anonymously, the yard read (`useShipyardQuery`) sends the
// token when signed in, and an anonymous call sends no headers at all (a CORS-simple request, no preflight). The spec has no header
// parameters and declares every error status without a body, so a 4xx still
// raises `ApiError` from the status text (or from a JSON body, if one came).
//
// A 401 on a read is a miss with no session to fetch live: `NotStoredError`, a neutral note, never a sign-in prompt.
//
// The POST .../refresh routes additionally require the `universe:refresh` scope (decision 20). Exactly one is called
// from this UI: `rereadGate`, on a press of "Re-read gate" in the Jump dialog (meta#351, at most 2 game calls), and
// `readConstructionSite`, on a press of "Read site" / "Read again" (meta#521, one game call). The three that re-walk are
// not; nor is `forceRefresh`.
export const navigationService = {
  // The known-systems list (meta#201): answered from navigation-service's store alone, for any caller, never from the
  // game. It takes no token and sends no headers (a CORS-simple request), even for a signed-in operator.
  getSystems: () => unwrap(client.GET("/api/navigation/v1/systems")),
  getWaypoint: (symbol: string, authToken?: AuthToken) =>
    storedRead(
      unwrap(client.GET("/api/navigation/v1/waypoints/{symbol}", { params: { path: { symbol } }, ...bearer(authToken) })),
      401,
    ),
  getSystemWaypoints: (systemSymbol: string, authToken?: AuthToken) =>
    storedRead(
      unwrap(
        client.GET("/api/navigation/v1/systems/{systemSymbol}/waypoints", {
          params: { path: { systemSymbol } },
          ...bearer(authToken),
        }),
      ),
      401,
    ),
  getMarket: (waypointSymbol: string, authToken?: AuthToken) =>
    storedRead(
      unwrap(
        client.GET("/api/navigation/v1/waypoints/{symbol}/market", {
          params: { path: { symbol: waypointSymbol } },
          ...bearer(authToken),
        }),
      ),
      401,
    ),
  getShipyard: (waypointSymbol: string, authToken?: AuthToken) =>
    storedRead(
      unwrap(
        client.GET("/api/navigation/v1/waypoints/{symbol}/shipyard", {
          params: { path: { symbol: waypointSymbol } },
          ...bearer(authToken),
        }),
      ),
      401,
    ),
  // The construction site as stored (meta#521): from the store alone for any caller, never a game call, so it takes no
  // token and sends no headers.
  getConstructionSite: (waypointSymbol: string) =>
    unwrap(client.GET("/api/navigation/v1/waypoints/{symbol}/construction", { params: { path: { symbol: waypointSymbol } } })),
  // One press of "Read site" / "Read again": exactly one game call, needs `universe:refresh`.
  readConstructionSite: (waypointSymbol: string, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/navigation/v1/waypoints/{symbol}/construction/refresh", {
        params: { path: { symbol: waypointSymbol } },
        ...bearer(authToken),
      }),
    ),
  // One press of "Re-read gate" (meta#351): the token goes through `bearer` on this call only, never cached.
  rereadGate: (systemSymbol: string, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/navigation/v1/systems/{systemSymbol}/gate/refresh", {
        params: { path: { systemSymbol } },
        ...bearer(authToken),
      }),
    ),
};
