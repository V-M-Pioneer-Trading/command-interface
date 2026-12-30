import { useRankQuery, useAgentQuery } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import type { AgentRank } from "../../api/agentService";
import { BandMenu } from "../common/BandMenu";
import { resetIn } from "./resetIn";
import "./RankStats.css";

type Ranking = NonNullable<AgentRank["ranking"]>;

/** Its own component, so the shared clock's tick re-renders this stat and nothing else. */
function ResetStat({ nextResetAt }: { nextResetAt: string | null }) {
  const now = useNow();
  return (
    <span className="lcars-agent-stats__stat">
      RESET IN <strong>{resetIn(nextResetAt, now)}</strong>
    </span>
  );
}

/** The first three, and our line under them unless we are one of the three. Equal credits share a place. */
function RankList({ ranking, us }: { ranking: Ranking; us: string | undefined }) {
  const { rank, top, computedAt } = ranking;
  const among = top.some((a) => a.symbol === us);
  // Without our symbol a rank of 3 or better may be one of the three lines, so no line of our own is added.
  const ownLine = !among && (us !== undefined || rank > 3);
  return (
    <>
      <ul className="lcars-rank__list">
        {top.map((a) => (
          <li key={a.symbol} className="lcars-rank__line" aria-current={a.symbol === us ? "true" : undefined}>
            <span>{top.findIndex((b) => b.credits === a.credits) + 1}</span>
            <span>{a.symbol}</span>
            <span>{a.credits.toLocaleString()}</span>
          </li>
        ))}
        {ownLine && (
          <li className="lcars-rank__line lcars-rank__line--own" aria-current="true">
            <span>{rank}</span>
            <span>{us ?? "Us"}</span>
          </li>
        )}
      </ul>
      <p className="lcars-rank__when">
        Worked out {new Date(computedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
      </p>
    </>
  );
}

/** Our rank and the time to the next reset, from agent-service's one stored read (meta#526). */
export function RankStats() {
  const { data, isError } = useRankQuery();
  // The same entry the stats beside this read: no request of its own, only our symbol, to find our line in the three.
  const { data: agent } = useAgentQuery();
  // A failed refetch keeps the old answer in the cache; this read shows "—" then, never the old number.
  const answer = isError ? undefined : data;
  const ranking = answer?.ranking ?? null;

  return (
    <>
      <BandMenu
        className="lcars-rank"
        triggerClassName="lcars-agent-stats__stat lcars-rank__trigger"
        trigger={
          <>
            RANK <strong>{ranking ? `${String(ranking.rank)} of ${String(ranking.agents)}` : "—"}</strong>{" "}
            <span aria-hidden="true">▾</span>
          </>
        }
      >
        {() => (ranking ? <RankList ranking={ranking} us={agent?.symbol} /> : "—")}
      </BandMenu>
      <ResetStat nextResetAt={answer?.nextResetAt ?? null} />
    </>
  );
}
