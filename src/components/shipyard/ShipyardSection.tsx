import { useState, type ReactNode } from "react";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { agentService } from "../../api/agentService";
import { ApiError } from "../../api/client";
import type { Shipyard, Waypoint } from "../../api/navigationService";
import { SCOPE_FLEET_CONTROL, useOperator } from "../../context/OperatorContext";
import { useAlerts } from "../../context/AlertContext";
import { useAgentQuery, useKnobsQuery, useShipsQuery, useShipyardQuery, useSystemWaypointsQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { autopilotHref, shipyardHref, systemHref, type Route } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { shortSymbol, systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { Panel } from "../common/Panel";
import { PillButton } from "../common/PillButton";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import { SpriteDefs } from "../map/SpriteDefs";
import { dataOnly } from "../ship/dataOnly";
import { Sprite } from "../system/Sprite";
import { typeWords } from "../system/typeCopy";
import { buyGate } from "./buyGate";
import { NOT_CACHED_NOTE, UNPRICED_NOTE, readYard, shipyardsIn, type YardShip } from "./yard";
import "./ShipyardSection.css";

type ShipyardRoute = Extract<Route, { kind: "shipyard" }>;

/** The mutation key of a ship purchase, so a purchase in flight at one yard blocks Buy at every yard. */
const PURCHASE_KEY = ["purchaseShip"] as const;

const credits = (n: number | undefined) => (n === undefined ? "—" : formatNumber(n));

function Strip({
  system,
  symbol,
  type,
  yards,
}: {
  system: string;
  symbol: string;
  /** The waypoint's type, once known. */
  type: string | undefined;
  /** Every shipyard of the system. */
  yards: readonly Waypoint[];
}) {
  const here = yards.some((y) => y.symbol === symbol);
  // A switch between two yards or more; a waypoint with no yard of its own still offers the one yard there is.
  const showSwitch = yards.length >= 2 || (yards.length === 1 && !here);
  return (
    <header className="lcars-shipyard__strip">
      <a className="lcars-shipyard__back" href={systemHref(system)}>‹ {system}</a>
      <h2 className="lcars-shipyard__title">Shipyard · {symbol}</h2>
      {type !== undefined && <span className="lcars-shipyard__type">{typeWords(type)}</span>}
      {showSwitch && (
        <nav className="lcars-shipyard__switch" aria-label={`Shipyards in ${system}`}>
          {yards.map((y) => (
            <a key={y.symbol} href={shipyardHref(y.symbol)} aria-current={y.symbol === symbol ? "page" : undefined}>
              {shortSymbol(y.symbol, system)}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}

function YardRow({ ship, chosen, onPick }: { ship: YardShip; chosen: boolean; onPick: () => void }) {
  return (
    <li>
      <button type="button" className="lcars-shipyard__row" aria-pressed={chosen} onClick={onPick}>
        <Sprite id={ship.spriteId} size={48} />
        <span className="lcars-shipyard__row-main">
          <span className="lcars-shipyard__name">{ship.name}</span>
          {ship.description !== "" && <span className="lcars-shipyard__desc">{ship.description}</span>}
        </span>
        <span className="lcars-shipyard__supply">{ship.supply}</span>
        <span className="lcars-shipyard__price">{credits(ship.price)}</span>
      </button>
    </li>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="lcars-shipyard__fact">
      <span className="lcars-shipyard__label">{label}</span>
      <span>{children}</span>
    </div>
  );
}

/**
 * The yard's types on the left, the chosen one on the right with its fit, the price, the credits after and the cash
 * floor, then Buy and its Confirm. What the buttons may do is `buyGate`'s alone; this draws it. The choice is a type
 * string, so a refetch keeps it while the type is listed and falls back to the first when it is not.
 */
function YardBody({ symbol, yard }: { symbol: string; yard: Shipyard }) {
  const { ships, unpriced } = readYard(yard);
  const [pick, setPick] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const { can, getToken } = useOperator();
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const agent = useAgentQuery();
  const knobs = useKnobsQuery();
  const fleet = useShipsQuery();

  // Awaited by both callbacks, so the mutation stays pending until the agent read is refetched: no Buy on the balance
  // from before the purchase, also when the purchase landed but its reply failed (5xx, timeout).
  const reread = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.ships() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.agent() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.shipyard(symbol) }),
    ]);
  const purchase = useMutation({
    mutationKey: PURCHASE_KEY,
    mutationFn: async (shipType: string) => agentService.purchaseShip(shipType, symbol, await getToken()),
    onSuccess: async () => {
      await reread();
      setConfirming(null);
    },
    // The alert first, so the failure shows at once; Confirm stays open and is gated again on the re-read balance.
    onError: async (err: Error) => {
      pushAlert(err.message || "Purchase failed");
      await reread();
    },
  });
  const purchasing = useIsMutating({ mutationKey: PURCHASE_KEY }) > 0;

  const chosen = ships.find((s) => s.type === pick) ?? ships[0];
  // Settled while rendering: a Confirm open for a type that is no longer the chosen one is closed for good.
  if (confirming !== null && confirming !== chosen?.type) setConfirming(null);

  if (chosen === undefined) return <p className="lcars-shipyard__note">No ship types listed</p>;

  const gate = buyGate({ price: chosen.price, agent, knobs, hasControl: can(SCOPE_FLEET_CONTROL), purchasing });
  const floorText = typeof gate.floor === "number" ? formatNumber(gate.floor) : gate.floor;
  // Only when the ships read answered: an unanswered read says nothing about where our ships are.
  const nobodyHere =
    fleet.status === "success" && !fleet.data.some((s) => s.nav.waypointSymbol === symbol && s.nav.status !== "IN_TRANSIT");

  const choose = (type: string) => {
    setPick(type);
    setConfirming(null);
  };

  return (
    <div className="lcars-shipyard__body">
      <svg className="lcars-shipyard__defs" aria-hidden="true">
        <SpriteDefs ids={[...new Set(ships.map((s) => s.spriteId))]} />
      </svg>
      <Panel title="Ships for sale here" accent="lavender" className="lcars-shipyard__list">
        <ul className="lcars-shipyard__rows">
          {ships.map((s) => (
            <YardRow key={s.type} ship={s} chosen={s.type === chosen.type} onPick={() => { choose(s.type); }} />
          ))}
        </ul>
        {unpriced && <p className="lcars-shipyard__note">{UNPRICED_NOTE}</p>}
      </Panel>

      <Panel title={chosen.name} accent="tan" className="lcars-shipyard__detail">
        <div className="lcars-shipyard__head">
          <Sprite id={chosen.spriteId} size={96} />
          {chosen.description !== "" && <p className="lcars-shipyard__blurb">{chosen.description}</p>}
        </div>
        <Fact label="Frame">{chosen.frame}</Fact>
        <Fact label="Reactor">{chosen.reactor}</Fact>
        <Fact label="Engine">{chosen.engine}</Fact>
        <Fact label="Modules">{chosen.modules}</Fact>
        <Fact label="Mounts">{chosen.mounts}</Fact>
        <Fact label="Cargo · Fuel · Crew">{chosen.capacity}</Fact>

        <div className="lcars-shipyard__pay">
          <Fact label="Price">{credits(chosen.price)}</Fact>
          <Fact label="Credits after">{credits(gate.creditsAfter ?? undefined)}</Fact>
          <Fact label="Reserve floor · credit.reserveFloor">{floorText}</Fact>
        </div>
        {gate.short > 0 && chosen.price !== undefined && (
          <p className="lcars-shipyard__short" role="status">
            {gate.creditsAfter !== null && gate.creditsAfter >= 0 ? (
              <>
                It would leave {formatNumber(gate.creditsAfter)} credits, under the floor of {floorText}. Earn{" "}
                {formatNumber(gate.short)} more, or lower the floor in <a href={autopilotHref("knobs")}>Knobs</a>.
              </>
            ) : (
              <>
                It costs {formatNumber(chosen.price)}, more than the {credits(gate.credits ?? undefined)} credits you have. The floor of{" "}
                {floorText} needs {formatNumber(gate.short)} more.
              </>
            )}
          </p>
        )}

        <p className="lcars-shipyard__pool">The new ship joins the idle pool. The autopilot takes it from there when it needs one.</p>

        <div className="lcars-shipyard__actions">
          <PillButton
            accent="orange"
            disabled={gate.buy.disabled}
            title={gate.buy.title}
            onClick={() => { setConfirming(confirming === chosen.type ? null : chosen.type); }}
          >
            {gate.buy.label}
          </PillButton>
          {confirming === chosen.type && chosen.price !== undefined && (
            <PillButton
              accent="red"
              disabled={gate.confirm.disabled}
              title={gate.confirm.title}
              onClick={() => { purchase.mutate(chosen.type); }}
            >
              {purchase.isPending ? "Purchasing..." : `Confirm (${String(chosen.price)}cr)`}
            </PillButton>
          )}
        </div>
        {nobodyHere && (
          <p className="lcars-shipyard__note">Buying needs one of your ships at this waypoint. Nobody is: send one first.</p>
        )}
      </Panel>
    </div>
  );
}

/** One yard's read: a list already on screen stays through a failed refetch; a 401 for a visitor is the cache line. */
function YardScreen({ symbol }: { symbol: string }) {
  const { isSignedIn } = useOperator();
  const query = useShipyardQuery(symbol);
  const source: QueryStateSource<Shipyard> =
    !isSignedIn && query.data === undefined && query.error instanceof ApiError && query.error.status === 401
      ? { isError: true, error: { message: NOT_CACHED_NOTE } }
      : dataOnly(query);
  return (
    <QueryState query={source} empty="No ship types known" notConfigured="No ship types known">
      {(yard) => <YardBody symbol={symbol} yard={yard} />}
    </QueryState>
  );
}

/**
 * `#/shipyard/<waypoint symbol>`: buying a ship by hand. This part answers for the waypoint (loading, the error, not
 * known, no shipyard) and keeps the strip with the switch between the system's yards; a yard goes to `YardScreen`,
 * keyed by the symbol so a switch drops the choice and an open Confirm. The yard is read only for a waypoint that
 * carries the SHIPYARD trait. Nothing is sent before Confirm.
 */
export function ShipyardSection({ symbol }: { symbol: ShipyardRoute["symbol"] }) {
  const system = systemSymbolFromWaypoint(symbol) ?? symbol;
  const query = useSystemWaypointsQuery(system);

  return (
    <div className="lcars-shipyard">
      <QueryState query={dataOnly(query)} empty="No waypoints" notConfigured="No waypoints">
        {(response) => {
          const waypoint = response.data.find((w) => w.symbol === symbol);
          const yards = shipyardsIn(response.data);
          return (
            <>
              <Strip system={system} symbol={symbol} type={waypoint?.type} yards={yards} />
              {waypoint === undefined ? (
                <p className="lcars-shipyard__note">No waypoint {symbol} known</p>
              ) : !yards.some((y) => y.symbol === symbol) ? (
                <p className="lcars-shipyard__note">{symbol} has no shipyard</p>
              ) : (
                <YardScreen key={symbol} symbol={symbol} />
              )}
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
