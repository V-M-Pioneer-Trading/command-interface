import { storedRead } from "./client";
import { config } from "./config";
import { bearer, serviceClient, unwrap, type AuthToken } from "./serviceClient";
import type { components, paths } from "../generated/agent-service";

// Types keep the spec's schema names. Call sites import them from here.
type Schemas = components["schemas"];
export type Agent = Schemas["Agent"];
export type AgentRank = Schemas["AgentRank"];
export type Ship = Schemas["Ship"];
export type ShipCargo = Schemas["ShipCargo"];
export type ShipNav = Schemas["ShipNav"];
export type CargoItem = Schemas["CargoItem"];
export type Contract = Schemas["Contract"];
export type FleetMoney = Schemas["FleetMoney"];
export type FleetEarnings = Schemas["FleetEarnings"];
export type ShipsEarnings = Schemas["ShipsEarnings"];
export type RoutesEarnings = Schemas["RoutesEarnings"];
/** The windows of the routes read: the last hour, 6 h, since the reset. */
export type RoutesWindow = "1h" | "6h" | "reset";
export type ContractMoney = Schemas["ContractMoney"];
export type ContractsEarnings = Schemas["ContractsEarnings"];

/** The windows the screens name, in hours: sent with the read, so the words and the read cannot drift. */
export const FLEET_EARNINGS_HOURS = 24;
export const SHIP_EARNINGS_HOURS = 6;

const client = serviceClient<paths>(config.agentServiceUrl);

// The stored-copy reads are public (meta#199): a visitor reads what the operator sees, and the reads send NO headers
// (no `bearer`: a CORS-simple request, no preflight, no introspection per poll). Writes require fleet:control, same as
// fleet-service. No game credential travels — st-gateway injects it upstream (decision 5).
export const agentService = {
  // A 503 on a copy read is "no copy yet": `NotStoredError`, shown as a neutral note.
  // The reads come from agent-service's stored copy, never the game (meta#297): the old live routes
  // (`/agent`, `/ships`, `/contracts`, `/current-agent`) are not called from here.
  getAgent: () => storedRead(unwrap(client.GET(`/api/agent/v1/copy/agent`)), 503),
  getShips: () => storedRead(unwrap(client.GET(`/api/agent/v1/copy/ships`)), 503),
  getContracts: () => storedRead(unwrap(client.GET(`/api/agent/v1/copy/contracts`)), 503),
  // The money ledger (meta#475): stored reads, public, no headers, no game call.
  getFleetEarnings: () => unwrap(client.GET(`/api/agent/v1/earnings`, { params: { query: { hours: FLEET_EARNINGS_HOURS } } })),
  getShipEarnings: () => unwrap(client.GET(`/api/agent/v1/earnings/ships`, { params: { query: { hours: SHIP_EARNINGS_HOURS } } })),
  getRouteEarnings: (window: RoutesWindow) => unwrap(client.GET(`/api/agent/v1/earnings/routes`, { params: { query: { window } } })),
  getContractEarnings: () => unwrap(client.GET(`/api/agent/v1/earnings/contracts`)),
  /** Our rank and the next reset time (meta#525): stored, public, no headers, no game call. */
  getRank: () => unwrap(client.GET(`/api/agent/v1/rank`)),
  /** When the copy was last reconciled with the game; answered from our own store. */
  getCopyStatus: () => storedRead(unwrap(client.GET(`/api/agent/v1/copy`)), 503),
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
