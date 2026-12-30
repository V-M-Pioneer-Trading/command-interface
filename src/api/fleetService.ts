import { config } from "./config";
import { bearer, serviceClient, unwrap, type AuthToken } from "./serviceClient";
import type { components, paths } from "../generated/fleet-service";

// Types keep the spec's schema names. Call sites import them from here.
type Schemas = components["schemas"];
export type Cooldown = Schemas["Cooldown"];
export type ShipSurvey = Schemas["ShipSurvey"];
export type FlightMode = Schemas["PatchNavRequestBody"]["flightMode"];
export type RefineProduct = Schemas["RefineRequestBody"]["produce"];

// Display order. Every value must be a spec flight mode; a mode the spec adds is not shown until listed here.
export const FLIGHT_MODES = ["DRIFT", "STEALTH", "CRUISE", "BURN"] as const satisfies readonly FlightMode[];

// The refine products in display order. Every value must be a spec product; one the spec adds is not offered until listed here.
export const REFINE_PRODUCTS = ["IRON", "COPPER", "SILVER", "GOLD", "ALUMINUM", "PLATINUM", "URANITE", "MERITIUM", "FUEL"] as const satisfies readonly RefineProduct[];

const client = serviceClient<paths>(config.fleetServiceUrl);

// One credential: `authToken`, the Clerk session. fleet-service verifies it
// (fleet:control on every mutation) and
// forwards it to st-gateway, which injects the game token and derives queue
// priority from the session it just verified — auth-design.md decisions 2 and 5.
//
// The spec declares `Authorization` a required header parameter on every
// operation, so it travels in `params.header`, not through `bearer`. The token
// is passed per call and never stored.
function authHeader(authToken: AuthToken) {
  // Boundary: with no Clerk session the spec's "required" does not hold: send
  // no Authorization header at all (never `""`, never `Bearer null`) and let
  // fleet-service answer 401, as it did before the generated client.
  return (bearer(authToken).headers ?? {}) as { Authorization: string };
}

const shipParams = (shipSymbol: string, authToken: AuthToken) => ({
  params: { path: { shipSymbol }, header: authHeader(authToken) },
});

export const fleetService = {
  orbit: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/orbit", shipParams(shipSymbol, authToken))),
  dock: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/dock", shipParams(shipSymbol, authToken))),
  navigate: (shipSymbol: string, waypointSymbol: string, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/fleet/v1/ships/{shipSymbol}/navigate", {
        ...shipParams(shipSymbol, authToken),
        body: { waypointSymbol },
      }),
    ),
  // Leaving the system: `waypointSymbol` is the destination gate (jump) or a waypoint of another system (warp). One game call each.
  jump: (shipSymbol: string, waypointSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/jump", { ...shipParams(shipSymbol, authToken), body: { waypointSymbol } })),
  warp: (shipSymbol: string, waypointSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/warp", { ...shipParams(shipSymbol, authToken), body: { waypointSymbol } })),
  extract: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/extract", shipParams(shipSymbol, authToken))),
  // The survey answer (`ShipSurvey`, open) goes back as the request body
  // (`Survey`, closed `size` enum) unchanged: SpaceTraders checks the survey it
  // issued, so the body stays exactly what fleet-service answered.
  extractWithSurvey: (shipSymbol: string, survey: ShipSurvey, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/fleet/v1/ships/{shipSymbol}/extract/survey", {
        ...shipParams(shipSymbol, authToken),
        // Boundary: `size` is a plain string in the answer and an enum in the
        // request. A field SpaceTraders adds to a survey makes fleet-service
        // reject it (400, `throw-on-extras`), as it did before.
        body: survey as Schemas["Survey"],
      }),
    ),
  // Give units in the hold to the construction site the ship is at (meta#521): one game call, nothing is spent. After a
  // 5xx or no answer the goods may have been taken.
  supplyConstruction: (shipSymbol: string, waypointSymbol: string, tradeSymbol: string, units: number, authToken: AuthToken) =>
    unwrap(
      client.POST("/api/fleet/v1/ships/{shipSymbol}/construction/supply", {
        ...shipParams(shipSymbol, authToken),
        body: { waypointSymbol, tradeSymbol, units },
      }),
    ),
  survey: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/survey", shipParams(shipSymbol, authToken))),
  refuel: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/refuel", shipParams(shipSymbol, authToken))),
  // Outfitting: each is one game call and spends credits (the game's modification fee).
  installMount: (shipSymbol: string, symbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/mounts/install", { ...shipParams(shipSymbol, authToken), body: { symbol } })),
  removeMount: (shipSymbol: string, symbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/mounts/remove", { ...shipParams(shipSymbol, authToken), body: { symbol } })),
  installModule: (shipSymbol: string, symbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/modules/install", { ...shipParams(shipSymbol, authToken), body: { symbol } })),
  removeModule: (shipSymbol: string, symbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/modules/remove", { ...shipParams(shipSymbol, authToken), body: { symbol } })),
  // Jettison: the goods are lost; one game call. The spec's body field is `symbol`.
  jettison: (shipSymbol: string, symbol: string, units: number, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/jettison", { ...shipParams(shipSymbol, authToken), body: { symbol, units } })),
  // Negotiate a new contract with the faction at the ship's waypoint; one game call.
  negotiateContract: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/negotiate/contract", shipParams(shipSymbol, authToken))),
  // Second batch of hand actions (meta#344): each is one game call; the game decides, nothing is checked here.
  siphon: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/siphon", shipParams(shipSymbol, authToken))),
  refine: (shipSymbol: string, produce: RefineProduct, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/refine", { ...shipParams(shipSymbol, authToken), body: { produce } })),
  scanSystems: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/scan/systems", shipParams(shipSymbol, authToken))),
  scanWaypoints: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/scan/waypoints", shipParams(shipSymbol, authToken))),
  scanShips: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/scan/ships", shipParams(shipSymbol, authToken))),
  chart: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/chart", shipParams(shipSymbol, authToken))),
  repair: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/repair", shipParams(shipSymbol, authToken))),
  scrap: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST("/api/fleet/v1/ships/{shipSymbol}/scrap", shipParams(shipSymbol, authToken))),
  // The price reads are game reads that need fleet:control: only the Repair… / Scrap… Confirm sends them, once per open.
  repairPrice: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.GET("/api/fleet/v1/ships/{shipSymbol}/repair", shipParams(shipSymbol, authToken))),
  scrapPrice: (shipSymbol: string, authToken: AuthToken) =>
    unwrap(client.GET("/api/fleet/v1/ships/{shipSymbol}/scrap", shipParams(shipSymbol, authToken))),
  deliverContract: (
    contractId: string,
    shipSymbol: string,
    tradeSymbol: string,
    units: number,
    authToken: AuthToken,
  ) =>
    unwrap(
      client.POST("/api/fleet/v1/contracts/{contractId}/deliver", {
        params: { path: { contractId }, header: authHeader(authToken) },
        body: { shipSymbol, tradeSymbol, units },
      }),
    ),
  setFlightMode: (shipSymbol: string, flightMode: FlightMode, authToken: AuthToken) =>
    unwrap(
      client.PATCH("/api/fleet/v1/ships/{shipSymbol}/nav", {
        ...shipParams(shipSymbol, authToken),
        body: { flightMode },
      }),
    ),
  // `shipSymbol` in the body is the *target* ship.
  transferCargo: (
    shipSymbol: string,
    tradeSymbol: string,
    units: number,
    targetShipSymbol: string,
    authToken: AuthToken,
  ) =>
    unwrap(
      client.POST("/api/fleet/v1/ships/{shipSymbol}/transfer", {
        ...shipParams(shipSymbol, authToken),
        body: { tradeSymbol, units, shipSymbol: targetShipSymbol },
      }),
    ),
};
