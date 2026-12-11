import { useAnomaliesDigestQuery, useShipsQuery } from "../../hooks/queries";
import { shipHref } from "../../routing/route";
import { formatEventTime } from "../../utils/eventLog";
import { ANOMALIES_NOT_CONFIGURED, groupProblems } from "../autopilot/openProblems";
import { ProblemDetails } from "../common/Disclosure";
import { QueryState } from "../common/QueryState";
import { problemCards } from "./problemCards";
import "./ProblemsTab.css";

/**
 * The Problems tab: one card per open problem of the digest the band reads (no params, so these cards are the band's
 * count), what and where and since when, with a link to the ship when the detail names one. The ships read only says
 * where a ship is now: without it a card names the ship alone.
 */
export function ProblemsTab() {
  const digest = useAnomaliesDigestQuery();
  const ships = useShipsQuery().data;

  return (
    <QueryState query={digest} notConfigured={ANOMALIES_NOT_CONFIGURED} empty={ANOMALIES_NOT_CONFIGURED}>
      {(data) => {
        const cards = problemCards(groupProblems(data.anomalies), ships ?? []);
        if (cards.length === 0) return <p className="lcars-query-state lcars-query-state--muted">No open problems</p>;
        return (
          <ul className="lcars-overview-problems">
            {cards.map((card) => (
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
                {card.shipSymbol !== null && (
                  <a className="lcars-overview-problems__ship" href={shipHref(card.shipSymbol)}>
                    Open {card.shipSymbol} ›
                  </a>
                )}
              </li>
            ))}
          </ul>
        );
      }}
    </QueryState>
  );
}
