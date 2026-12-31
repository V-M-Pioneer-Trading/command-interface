import { useAnomaliesDigestQuery, useShipsQuery } from "../../hooks/queries";
import { formatEventTime } from "../../utils/eventLog";
import { AcknowledgeButton } from "../autopilot/AcknowledgeButton";
import { ANOMALIES_NOT_CONFIGURED, noneOpenWords, splitProblems } from "../autopilot/openProblems";
import { ProblemDetails } from "../common/Disclosure";
import { QueryState } from "../common/QueryState";
import { RepairLink } from "../ship/RepairLink";
import { problemCards, type ProblemCard } from "./problemCards";
import { whyNotPickable, type Pickable, type RowTarget } from "./pickTargets";
import "./ProblemsTab.css";

/** What a card picks: its ship, or with no ship its market's waypoint; `null` when the detail names neither. */
const targetOf = (card: ProblemCard): RowTarget | null => {
  if (card.shipSymbol !== null) return { kind: "ship", symbol: card.shipSymbol };
  if (card.waypointSymbol !== null) return { kind: "waypoint", symbol: card.waypointSymbol };
  return null;
};

/**
 * The Problems tab: one card per open problem (`splitProblems`) of the digest the strip reads (no params, so these cards
 * are the strip's count), what and where and since when, with a button that picks the ship (or, with no ship, the market's waypoint) on
 * the map when the detail names one: the same rule as a row of the Ships tab, and a disabled button when that ship or
 * waypoint is not in the system the map shows. A problem naming neither has no button and picks nothing. The ships
 * read only says where a ship is now: without it a card names the ship alone.
 */
export function ProblemsTab({ pickable, onPick }: { pickable: Pickable; onPick: (target: RowTarget) => void }) {
  const digest = useAnomaliesDigestQuery();
  const ships = useShipsQuery().data;

  return (
    <QueryState query={digest} notConfigured={ANOMALIES_NOT_CONFIGURED} empty={ANOMALIES_NOT_CONFIGURED}>
      {(data) => {
        const { open, acknowledged } = splitProblems(data.anomalies);
        const cards = problemCards(open, ships ?? []);
        if (cards.length === 0) return <p className="lcars-query-state lcars-query-state--muted">{noneOpenWords(acknowledged.length)}</p>;
        return (
          <ul className="lcars-overview-problems">
            {cards.map((card) => {
              const target = targetOf(card);
              const why = target === null ? null : whyNotPickable(target, pickable);
              return (
                <li key={card.dedupeKey} className="lcars-overview-problems__card">
                  <span className="lcars-overview-problems__type">{card.title}</span>
                  {card.sentence && <span className="lcars-overview-problems__detail">{card.sentence}</span>}
                  {card.detail && <ProblemDetails title={card.title} detail={card.detail} />}
                  <dl className="lcars-overview-problems__facts">
                    <dt>Where</dt>
                    <dd>{card.where}</dd>
                    <dt>Since</dt>
                    <dd>{formatEventTime(card.since)}</dd>
                  </dl>
                  {card.repairShip !== undefined && <RepairLink symbol={card.repairShip} />}
                  {target !== null && (
                    <button
                      type="button"
                      className="lcars-overview-problems__ship"
                      disabled={why !== null}
                      title={why ?? undefined}
                      onClick={() => { onPick(target); }}
                    >
                      Show {target.symbol} on the map ›
                    </button>
                  )}
                  <AcknowledgeButton dedupeKey={card.dedupeKey} acknowledged={false} />
                </li>
              );
            })}
          </ul>
        );
      }}
    </QueryState>
  );
}
