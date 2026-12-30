import type { ReactNode } from "react";
import { useAgentQuery } from "../../hooks/queries";
import { RankStats } from "./RankStats";
import "./AgentStats.css";

/** An unavailable stat reads as "—", never as a blank space that looks broken. */
function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span className="lcars-agent-stats__stat">
      {label} <strong>{value ?? "—"}</strong>
    </span>
  );
}

/** Agent name, credits, rank, time to reset, faction and ship count, under the frame's band. */
export function AgentStats() {
  const { data: agent, isLoading } = useAgentQuery();

  // A query that has not answered and is not loading (it failed, or the copy is not stored yet) has no data, so keying
  // the placeholder off isLoading alone would leave the bar rendering four blank stats.
  const pending = isLoading ? "…" : null;

  return (
    <div className="lcars-agent-stats">
      <span className="lcars-agent-stats__symbol">{pending ?? agent?.symbol ?? "NO AGENT"}</span>
      <Stat label="CREDITS" value={pending ?? agent?.credits.toLocaleString()} />
      <RankStats />
      <Stat label="FACTION" value={pending ?? agent?.startingFaction} />
      <Stat label="SHIPS" value={pending ?? agent?.shipCount} />
    </div>
  );
}
