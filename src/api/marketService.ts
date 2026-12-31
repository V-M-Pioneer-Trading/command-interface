import { storedRead } from "./client";
import { config } from "./config";
import { bearer, serviceClient, unwrap, type AuthToken } from "./serviceClient";
import type { components, paths } from "../generated/market-service";

// Types keep the spec's schema names. Call sites import them from here.
type Schemas = components["schemas"];
export type Market = Schemas["Market"];
export type MarketTradeGood = Schemas["MarketTradeGood"];
export type Opportunity = Schemas["Opportunity"];
export type SystemOpportunities = Schemas["SystemOpportunities"];
export type SystemPriceHistory = Schemas["SystemPriceHistory"];
export type PriceSeries = Schemas["PriceSeries"];
export type SupplyChain = Schemas["SupplyChain"];

const client = serviceClient<paths>(config.marketServiceUrl);

// The history read's window is the last 24 h unless told; points are kept until the game resets, so asking from before
// any reset gives the whole of it.
const BEFORE_ANY_RESET = "2000-01-01T00:00:00Z";

// Reads only, there is nothing to write here. All of them are public and send no header, except `getMarket` with a token.
export const marketService = {
  // A waypoint's market (meta#480). Without a token: the stored one at any age, else 401 ("not stored"), never a game
  // call. A session adds a live read when the game was last asked over 60 s ago. `forceRefresh` is never sent.
  getMarket: (waypointSymbol: string, authToken?: AuthToken) =>
    storedRead(
      unwrap(
        client.GET("/api/market/v1/waypoints/{symbol}/market", {
          params: { path: { symbol: waypointSymbol } },
          ...bearer(authToken),
        }),
      ),
      401,
    ),
  // The reads below are of stored data only, never a game call: no token is sent.
  getSystemMarkets: (systemSymbol: string) =>
    unwrap(client.GET("/api/market/v1/systems/{systemSymbol}/markets", { params: { path: { systemSymbol } } })),
  /** What a good is made from and used for, with the system's markets that export each good. */
  getSupplyChain: (systemSymbol: string, goodSymbol: string) =>
    unwrap(client.GET("/api/market/v1/goods/{goodSymbol}/supply-chain", { params: { path: { goodSymbol }, query: { system: systemSymbol } } })),
  getOpportunities: (systemSymbol: string) =>
    unwrap(client.GET("/api/market/v1/systems/{systemSymbol}/opportunities", { params: { path: { systemSymbol } } })),
  /** Every market's price changes of one good in a system, since the last reset. */
  getGoodHistory: (systemSymbol: string, goodSymbol: string) =>
    unwrap(
      client.GET("/api/market/v1/systems/{systemSymbol}/goods/{goodSymbol}/history", {
        params: { path: { systemSymbol, goodSymbol }, query: { from: BEFORE_ANY_RESET } },
      }),
    ),
};
