import { useState, type ReactNode } from "react";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { agentService } from "../../api/agentService";
import type { Shipyard } from "../../api/navigationService";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { useAlerts } from "../../context/AlertContext";
import { ApiError } from "../../api/client";
import { holdPurchase, usePurchaseHold, usePurchaseHoldRelease } from "../../hooks/purchaseHold";
import { useAgentQuery, useKnobsQuery, useShipsQuery, useShipyardQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { autopilotHref } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { PillButton } from "../common/PillButton";
import { QueryState, type QueryStateSource } from "../common/QueryState";
import { PartGlyph, SpriteIcon } from "../common/SpriteIcon";
import { dataOnly } from "../ship/dataOnly";
import { buyGate } from "./buyGate";
import { UNPRICED_NOTE, readYard, type YardPart, type YardShip } from "./yard";
import "./ShipyardTab.css";

/** The mutation key of a ship purchase, so a purchase in flight at one yard blocks Buy at every yard. */
const PURCHASE_KEY = ["purchaseShip"] as const;

/** buyGate's reason for a purchase below the floor: the amount sentence tells it, so no second line repeats it. */
const FLOOR_REASON = "Below the reserve floor";

const credits = (n: number | undefined) => (n === undefined ? "—" : formatNumber(n));

function YardRow({ ship, chosen, onPick }: { ship: YardShip; chosen: boolean; onPick: () => void }) {
  return (
    <li>
      <button type="button" className="lcars-shipyard__row" aria-pressed={chosen} onClick={onPick}>
        <span className="lcars-shipyard__name">{ship.name}</span>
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
 * The yard's types as a list only as wide as its content, beside it the card of the chosen one: its fit, the price, the credits
 * after and the cash floor, then Buy and its Confirm, then why a control is shut. What the buttons may do is `buyGate`'s alone; this draws it. The choice is a type
 * string, so a refetch keeps it while the type is listed and falls back to the first when it is not.
 */
function YardBody({ symbol, yard }: { symbol: string; yard: Shipyard }) {
  const { ships, unpriced } = readYard(yard);
  const [pick, setPick] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const operator = useOperator();
  const { getToken } = operator;
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const agent = useAgentQuery();
  const knobs = useKnobsQuery();
  const fleet = useShipsQuery();

  // Awaited by both callbacks, so the mutation stays pending until the agent read is refetched: no Buy on the balance
  // from before the purchase. A failure with no clear answer also sets the hold, which stays until a copy check clears it.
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
    // Hook level, so it fires after an unmount. The hold is set first: only a 4xx proves the game never ran the request,
    // so anything else (5xx, timeout, a thrown fetch error) may hide a purchase that lands after the re-read below, and
    // a Confirm left open would turn live by itself when the hold lifts. A 4xx keeps Confirm open, gated on the re-read balance.
    onError: async (err: Error) => {
      if (!(err instanceof ApiError && err.status < 500)) {
        holdPurchase();
        setConfirming(null);
      }
      pushAlert(err.message || "Purchase failed");
      await reread();
    },
  });
  const purchasing = useIsMutating({ mutationKey: PURCHASE_KEY }) > 0;
  const heldAt = usePurchaseHold();
  usePurchaseHoldRelease(heldAt, reread);

  const chosen = ships.find((s) => s.type === pick) ?? ships[0];
  // Settled while rendering: a Confirm open for a type that is no longer the chosen one is closed for good.
  if (confirming !== null && confirming !== chosen?.type) setConfirming(null);

  if (chosen === undefined) return <p className="lcars-shipyard__note">No ship types listed</p>;

  const gate = buyGate({ price: chosen.price, agent, knobs, controlReason: gateReason(operator, SCOPE_FLEET_CONTROL), purchasing, held: heldAt !== null });
  // Why the control on screen is shut, as a line: Buy's reason, else the open Confirm's. The floor's reason is the amount sentence instead.
  const shut = gate.buy.title ?? (confirming === chosen.type ? gate.confirm.title : undefined);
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
      <section className="lcars-shipyard__list" aria-label="Ship types">
        <ul className="lcars-shipyard__rows">
          {ships.map((s) => (
            <YardRow key={s.type} ship={s} chosen={s.type === chosen.type} onPick={() => { choose(s.type); }} />
          ))}
        </ul>
        <p className="lcars-shipyard__legend">Columns: ship · price</p>
      </section>

      <section className="lcars-shipyard__detail" aria-label={`${chosen.name} card`}>
        <h4 className="lcars-shipyard__sub">{chosen.name}</h4>
        <div className="lcars-shipyard__head">
          <SpriteIcon id={chosen.spriteId} size={64} />
          {chosen.description !== "" && <p className="lcars-shipyard__blurb">{chosen.description}</p>}
        </div>
        <Fact label="Frame">{chosen.frame}</Fact>
        <Parts label="Reactor" parts={chosen.fit.reactor} none={chosen.reactor} />
        <Parts label="Engine" parts={chosen.fit.engine} none={chosen.engine} />
        <Parts label="Modules" parts={chosen.fit.modules} none={chosen.modules} />
        <Parts label="Mounts" parts={chosen.fit.mounts} none={chosen.mounts} />
        <Fact label="Cargo · Fuel · Crew">{chosen.capacity}</Fact>
        <Fact label="Supply">{chosen.supply}</Fact>

        <div className="lcars-shipyard__pay">
          <Fact label="Price">{credits(chosen.price)}</Fact>
          <Fact label="Credits after">{credits(gate.creditsAfter ?? undefined)}</Fact>
          <Fact label="Reserve floor · credit.reserveFloor">{floorText}</Fact>
        </div>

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
        {shut !== undefined && shut !== FLOOR_REASON && <p className="lcars-shipyard__reason">{shut}</p>}
        {unpriced && <p className="lcars-shipyard__note">{UNPRICED_NOTE}</p>}
        {nobodyHere && (
          <p className="lcars-shipyard__note">Buying needs one of your ships at this waypoint. Nobody is: send one first.</p>
        )}
      </section>
    </div>
  );
}

/**
 * The Shipyard tab of the waypoint panel: buying a ship by hand. Mount it only for a waypoint that carries the SHIPYARD
 * trait (the yard is read on mount, never for another waypoint), keyed by the waypoint so a pick drops the choice and an
 * open Confirm. A list already on screen stays through a failed refetch; a miss (401) is "Not stored yet" (QueryState).
 * Nothing is sent before Confirm.
 */
export function ShipyardTab({ symbol }: { symbol: string }) {
  const query = useShipyardQuery(symbol);
  const source: QueryStateSource<Shipyard> = dataOnly(query);
  return (
    <QueryState query={source} empty="No ship types known" notConfigured="No ship types known">
      {(yard) => <YardBody symbol={symbol} yard={yard} />}
    </QueryState>
  );
}

/** A part of the fit, or a list of them: each glyph before its name; without parts the yard's word ("—", "None") stands. */
function Parts({ label, parts, none }: { label: string; parts: YardPart[]; none: string }) {
  return (
    <Fact label={label}>
      {parts.length === 0 ? (
        none
      ) : (
        <ul className="lcars-shipyard__parts">
          {parts.map((part, i) => (
            <li key={`${String(i)}-${part.words}`}>
              <PartGlyph symbol={part.symbol} scale={2} />
              {part.words}
            </li>
          ))}
        </ul>
      )}
    </Fact>
  );
}
