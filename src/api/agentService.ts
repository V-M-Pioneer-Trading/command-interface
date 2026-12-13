import { config } from "./config";
import { bearer, serviceClient, unwrap, type AuthToken } from "./serviceClient";
import type { components, paths } from "../generated/agent-service";

// Types keep the spec's schema names. Call sites import them from here.
type Schemas = components["schemas"];
export type Agent = Schemas["Agent"];
export type Ship = Schemas["Ship"];
export type ShipCargo = Schemas["ShipCargo"];
export type ShipNav = Schemas["ShipNav"];
export type CargoItem = Schemas["CargoItem"];
export type Contract = Schemas["Contract"];

const client = serviceClient<paths>(config.agentServiceUrl);

// Reads require a signed-in Clerk session and no particular scope: they are
// reads about the one account the fleet plays, so not anonymous (auth-design.md
// decision 3), but they move nothing. Writes require fleet:control, same as
// fleet-service. No game credential travels — st-gateway injects it upstream
// (decision 5).
export const agentService = {
  // The reads come from agent-service's stored copy, never the game (meta#297): the old live routes
  // (`/agent`, `/ships`, `/contracts`, `/current-agent`) are not called from here.
  getAgent: (authToken: AuthToken) => unwrap(client.GET(`/api/agent/v1/copy/agent`, bearer(authToken))),
  getShips: (authToken: AuthToken) => unwrap(client.GET(`/api/agent/v1/copy/ships`, bearer(authToken))),
  getContracts: (authToken: AuthToken) => unwrap(client.GET(`/api/agent/v1/copy/contracts`, bearer(authToken))),
  /** When the copy was last reconciled with the game; answered from our own store. */
  getCopyStatus: (authToken: AuthToken) => unwrap(client.GET(`/api/agent/v1/copy`, bearer(authToken))),
  /** The one call that reaches the game for a full compare. Sent only by a press of the button; answers when done. Needs fleet:control. */
  reconcile: (authToken: AuthToken) => unwrap(client.POST(`/api/agent/v1/copy/reconcile`, bearer(authToken))),
  acceptContract: (contractId: string, authToken: AuthToken) =>
    unwrap(
      client.POST(`/api/agent/v1/contracts/{contractId}/accept`, {
        params: { path: { contractId } },
        ...bearer(authToken),
      }),
    ),
  fulfillContract: (contractId: string, authToken: AuthToken) =>
    unwrap(
      client.POST(`/api/agent/v1/contracts/{contractId}/fulfill`, {
        params: { path: { contractId } },
        ...bearer(authToken),
      }),
    ),
  purchaseCargo: (shipSymbol: string, symbol: string, units: number, authToken: AuthToken) =>
    unwrap(
      client.POST(`/api/agent/v1/ships/{shipSymbol}/purchase`, {
        params: { path: { shipSymbol } },
        body: { symbol, units },
        ...bearer(authToken),
      }),
    ),
  sell: (shipSymbol: string, symbol: string, units: number, authToken: AuthToken) =>
    unwrap(
      client.POST(`/api/agent/v1/ships/{shipSymbol}/sell`, {
        params: { path: { shipSymbol } },
        body: { symbol, units },
        ...bearer(authToken),
      }),
    ),
  purchaseShip: (shipType: string, waypointSymbol: string, authToken: AuthToken) =>
    unwrap(client.POST(`/api/agent/v1/ships/purchase`, { body: { shipType, waypointSymbol }, ...bearer(authToken) })),
};
