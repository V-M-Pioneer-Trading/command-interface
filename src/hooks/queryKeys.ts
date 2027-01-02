/**
 * Every TanStack Query cache key in one place.
 *
 * These are the identifiers components invalidate after a mutation, so a key
 * written out by hand in a component and a key written out by hand in
 * `queries.ts` are two chances to disagree — and a disagreement here fails
 * silently, as a panel that just never refreshes.
 *
 * Called with no arguments a key function returns its prefix, which is what
 * `invalidateQueries` matches on when the exact parameters aren't known at the
 * call site.
 *
 * Keys carry no credential. They used to be seeded with the pasted game token
 * so that changing it refetched everything; the Clerk session that replaced it
 * rotates on its own schedule, and keying on a rotating value would evict the
 * whole cache several times an hour. Signing out clears it explicitly instead.

 */
import type { AnomaliesDigestParams } from "../api/automationService";

/** Signed-out or not-yet-known symbols are passed through as-is, as before. */
type SymbolArg = string | null | undefined;

export const queryKeys = {
  systemHealth: () => ["systemHealth"] as const,
  agent: () => ["agent"] as const,
  rank: () => ["rank"] as const,
  ships: () => ["ships"] as const,
  /** When the stored copy was last reconciled (the services menu). */
  copyStatus: () => ["copyStatus"] as const,
  /** The purchase hold's copy-status read, one per hold; under `copyStatus()` so a Reconcile press refetches it. */
  purchaseHoldCopyStatus: (kind: "purchase" | "supply", heldAt: number | null) => ["copyStatus", "purchaseHold", kind, heldAt] as const,
  /** The one reconcile in flight (a mutation key: a remounted menu still sees it). */
  reconcile: () => ["reconcile"] as const,
  contracts: () => ["contracts"] as const,
  /** The known-systems list (the galaxy level): store-only, no token, one key. */
  knownSystems: () => ["knownSystems"] as const,
  /** The one gate re-read in flight (a mutation key, so a remounted dialog still sees it): at most 2 game calls per press (meta#351). */
  rereadGate: () => ["rereadGate"] as const,
  /** The roots of the three reads that send the session when there is one (a miss for a visitor is cached for good): reset when the operator signs in or out. */
  navigationReads: () => [["systemWaypoints"], ["market"], ["shipyard"]] as const,
  systemWaypoints: (systemSymbol: SymbolArg) => ["systemWaypoints", systemSymbol] as const,
  market: (waypointSymbol: SymbolArg) => ["market", waypointSymbol] as const,
  shipyard: (waypointSymbol: SymbolArg) => ["shipyard", waypointSymbol] as const,
  /** Every stored construction site (the prefix), and one of them (meta#521): read with no token. */
  constructions: () => ["construction"] as const,
  construction: (waypointSymbol: SymbolArg) => ["construction", waypointSymbol] as const,
  /** A system's construction project as automation-service answers it (meta#590); without a symbol, the prefix. */
  constructionProject: (systemSymbol?: SymbolArg) =>
    systemSymbol === undefined ? (["constructionProject"] as const) : (["constructionProject", systemSymbol] as const),
  /** The one press of "Ships that work on it" in flight for a system (a mutation key). */
  constructionShips: (systemSymbol: string) => ["constructionShips", systemSymbol] as const,
  /** The one press of "Read site" / "Read again" in flight for a site (a mutation key). */
  readSite: (waypointSymbol: SymbolArg) => ["readSite", waypointSymbol] as const,
  /** The yard as navigation-service has it stored, read with no token (a miss answers 401, never an upstream call): the Parts tool's fee. Not `shipyard`: that read sends the session. */
  storedShipyard: (waypointSymbol: SymbolArg) => ["storedShipyard", waypointSymbol] as const,
  /** A market as market-service has it stored, read with no token (a miss answers 401): the Cargo tool's "elsewhere" line. Not `market`: that read sends the session and polls. */
  storedMarket: (waypointSymbol: SymbolArg) => ["storedMarket", waypointSymbol] as const,
  /** A system's waypoints as navigation-service has them stored, read with no token (a miss answers 401): the Warp dialog's second step. Not `systemWaypoints`: that read sends the session. */
  storedSystemWaypoints: (systemSymbol: SymbolArg) => ["storedSystemWaypoints", systemSymbol] as const,
  /** The game's price for repairing or scrapping a ship, read once per open of that Confirm. Its own root: `ships` is invalidated by every action, and this read goes to the game. */
  shipPrice: (kind: "repair" | "scrap", shipSymbol: SymbolArg) => ["shipPrice", kind, shipSymbol] as const,
  /** The one ship action in flight for a ship (a mutation key, so a remounted screen still sees it). */
  shipAction: (shipSymbol: SymbolArg) => ["shipAction", shipSymbol] as const,
  /** Every ship's action key, for a filter over all ships (the Fleet's set-course dialog names ships with an action running). */
  anyShipAction: () => ["shipAction"] as const,
  /** One ship's manual-control press in flight (a mutation key, so a remounted button is still busy and a Fleet batch skips the ship). */
  manualControl: (shipSymbol: SymbolArg) => ["manualControl", shipSymbol] as const,
  /** Every ship's manual-control key, for a filter over all ships (the Fleet's set-course dialog). */
  anyManualControl: () => ["manualControl"] as const,
  /** The one Fleet group batch in flight (a mutation key, so a remounted Fleet section still sees it). */
  fleetBatch: () => ["fleetBatch"] as const,
  knobSave: () => ["knobSave"] as const,
  /** Surveys one ship took in this browser: written by `useShipActions`, never fetched (the API has no read for them). */
  surveys: (shipSymbol: SymbolArg) => ["surveys", shipSymbol] as const,
  /** The last answer of each Work job of one ship in this browser: written by `useShipActions`, never fetched. */
  workResults: (shipSymbol: SymbolArg) => ["workResults", shipSymbol] as const,

  /** The routines the service has loaded (meta#629): one read per page load, for every screen. */
  routines: () => ["routines"] as const,
  autopilotStatus: () => ["autopilotStatus"] as const,
  /** One ship's evaluation for its Assign buttons, read once per open and per change of whether assigning is possible (`changes`); never polled. */
  assignEvaluation: (shipSymbol: string, changes: number) => ["assignEvaluation", shipSymbol, changes] as const,
  /** The one confirm press of a ship in flight (a mutation key). */
  assign: (shipSymbol: string) => ["assign", shipSymbol] as const,
  /** The confirmed cycle this browser saw on a ship (written by the Assign block, never fetched), and how it ended. */
  seenCycle: (shipSymbol: string) => ["seenCycle", shipSymbol] as const,
  cycleEnd: (shipSymbol: string, cycle: string) => ["cycleEnd", shipSymbol, cycle] as const,
  /** Every ship's task in one read; no symbol, so each reader of one ship selects from the same entry. */
  shipTasks: () => ["shipTasks"] as const,
  /** The one hand accept in flight (a mutation key: a press that gets past a disabled button still finds it). */
  contractHandAccept: () => ["contractHandAccept"] as const,
  /** The one press that asks for a new contract in flight (meta#512). */
  contractAsk: () => ["contractAsk"] as const,
  /** What the autopilot decided about each contract (the Contracts section; needs `fleet:control`). */
  contractDecisions: () => ["contractDecisions"] as const,
  /** The fleet's earnings over time: one entry for the autopilot menu, the Overview strip and the Status tab, so they cannot differ. */
  earnings: () => ["earnings"] as const,
  shipEarnings: () => ["shipEarnings"] as const,
  contractEarnings: () => ["contractEarnings"] as const,
  routeEarnings: (window: string) => ["routeEarnings", window] as const,
  /** The mutation key of one problem's Acknowledge / Open again. */
  acknowledge: (dedupeKey: string) => ["acknowledge", dedupeKey] as const,
  anomaliesDigest: (params?: AnomaliesDigestParams) =>
    params ? (["anomaliesDigest", params] as const) : (["anomaliesDigest"] as const),
  /** The Log tab's read of every autopilot event (a fixed limit, so one key). */
  autopilotEvents: () => ["autopilotEvents"] as const,
  /** market-service's stored reads of one system (meta#489): public, no token. */
  systemMarkets: (systemSymbol: string) => ["systemMarkets", systemSymbol] as const,
  opportunities: (systemSymbol: string) => ["opportunities", systemSymbol] as const,
  goodHistory: (systemSymbol: string, goodSymbol: string) => ["goodHistory", systemSymbol, goodSymbol] as const,
  supplyChain: (systemSymbol: string, goodSymbol: string) => ["supplyChain", systemSymbol, goodSymbol] as const,
  knobs: () => ["knobs"] as const,
  plannerModel: () => ["plannerModel"] as const,
};
