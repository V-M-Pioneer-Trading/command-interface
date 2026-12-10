import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { navigationService } from "../../api/navigationService";
import type { Market, Shipyard, Waypoint } from "../../api/navigationService";
import { agentService } from "../../api/agentService";
import { PillButton } from "../common/PillButton";
import { useAlerts } from "../../context/AlertContext";
import { useAgentQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { useOperator, SCOPE_FLEET_CONTROL } from "../../context/OperatorContext";
import "./SystemCanvas.css";

/**
 * A waypoint's market and shipyard, for the map's two places that describe a waypoint (Overview's popover and the
 * System map's waypoint panel): the Market and Shipyard buttons its traits allow, each read on click only
 * (navigation-service may fetch live), the goods or the ship types, and Buy.
 *
 * Buy is the one place a map spends credits: two steps (Buy opens "Confirm (Ncr)", Confirm calls `purchaseShip`),
 * disabled without `fleet:control` or when the agent cannot pay, and a purchase invalidates the ships and the agent.
 * It lives here once so both places run the same path.
 */
export function WaypointTrade({ waypoint }: { waypoint: Waypoint }) {
  const [detail, setDetail] = useState<
    { kind: "market"; data: Market } | { kind: "shipyard"; data: Shipyard } | null
  >(null);
  const [loading, setLoading] = useState<"market" | "shipyard" | null>(null);
  const [activeType, setActiveType] = useState<string | null>(null);
  const { pushAlert } = useAlerts();
  const { data: agent } = useAgentQuery();
  const queryClient = useQueryClient();
  const { can, getToken } = useOperator();
  const hasControl = can(SCOPE_FLEET_CONTROL);

  const purchaseShipMutation = useMutation({
    mutationFn: async (shipType: string) => agentService.purchaseShip(shipType, waypoint.symbol, await getToken()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.ships() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.agent() });
      setActiveType(null);
    },
    onError: (err: Error) => pushAlert(err.message || "Purchase failed"),
  });

  const traitSymbols = waypoint.traits.map((t) => t.symbol);
  const hasMarket = traitSymbols.includes("MARKETPLACE");
  const hasShipyard = traitSymbols.includes("SHIPYARD");

  const loadMarket = async () => {
    setLoading("market");
    try {
      const market = await navigationService.getMarket(waypoint.symbol);
      setDetail({ kind: "market", data: market });
    } catch (err) {
      pushAlert((err instanceof Error && err.message) || "Failed to load market");
    } finally {
      setLoading(null);
    }
  };

  const loadShipyard = async () => {
    setLoading("shipyard");
    try {
      const shipyard = await navigationService.getShipyard(waypoint.symbol);
      setDetail({ kind: "shipyard", data: shipyard });
    } catch (err) {
      pushAlert((err instanceof Error && err.message) || "Failed to load shipyard");
    } finally {
      setLoading(null);
    }
  };

  return (
    <>
      <div className="lcars-waypoint-trade__actions">
        {hasMarket && (
          <PillButton accent="blue" onClick={() => { void loadMarket(); }} disabled={loading === "market"}>
            {loading === "market" ? "Loading..." : "Market"}
          </PillButton>
        )}
        {hasShipyard && (
          <PillButton accent="violet" onClick={() => { void loadShipyard(); }} disabled={loading === "shipyard"}>
            {loading === "shipyard" ? "Loading..." : "Shipyard"}
          </PillButton>
        )}
      </div>
      {detail?.kind === "market" &&
        ((detail.data.tradeGoods ?? []).length === 0 ? (
          <p className="lcars-waypoint-trade__none">No prices yet</p>
        ) : (
          <ul className="lcars-waypoint-trade__list">
            {(detail.data.tradeGoods ?? []).map((g) => (
              <li key={g.symbol}>
                {g.symbol} — sell {g.sellPrice} / buy {g.purchasePrice}
              </li>
            ))}
          </ul>
        ))}
      {detail?.kind === "shipyard" &&
        ((detail.data.shipTypes ?? []).length === 0 ? (
          <p className="lcars-waypoint-trade__none">No ship types listed</p>
        ) : (
          <ul className="lcars-waypoint-trade__list">
            {(detail.data.shipTypes ?? []).map((s) => {
              const priced = (detail.data.ships ?? []).find((sh) => sh.type === s.type);
              const cost = priced?.purchasePrice;
              const canAfford = agent?.credits === undefined || cost === undefined || agent.credits >= cost;

              return (
                <li key={s.type} className="lcars-waypoint-trade__shipyard-row">
                  <div className="lcars-waypoint-trade__shipyard-main">
                    <span>{s.type}</span>
                    <span>{cost !== undefined ? `${String(cost)}cr` : "—"}</span>
                    <PillButton
                      accent="orange"
                      disabled={cost === undefined || purchaseShipMutation.isPending || !hasControl}
                      title={
                        cost === undefined
                          ? "Dock a ship here to see price & buy"
                          : !hasControl
                            ? "Sign in with fleet:control to buy ships"
                            : undefined
                      }
                      onClick={() => { setActiveType(activeType === s.type ? null : s.type); }}
                    >
                      Buy
                    </PillButton>
                  </div>
                  {activeType === s.type && cost !== undefined && (
                    <div className="lcars-waypoint-trade__shipyard-confirm">
                      <PillButton
                        accent="red"
                        disabled={!canAfford || purchaseShipMutation.isPending || !hasControl}
                        title={!canAfford ? "Not enough credits" : undefined}
                        onClick={() => { purchaseShipMutation.mutate(s.type); }}
                      >
                        {purchaseShipMutation.isPending ? "Purchasing..." : `Confirm (${String(cost)}cr)`}
                      </PillButton>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ))}
    </>
  );
}
