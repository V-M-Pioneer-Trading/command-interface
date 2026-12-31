import type { ReactNode } from "react";
import type { SupplyChain } from "../../api/marketService";
import { useSupplyChainQuery } from "../../hooks/queries";
import "./supply.css";

/** The one read of the supply block: nothing while unanswered, its error line when it failed. */
export function SupplyRead({ system, good, children }: { system: string; good: string; children: (read: SupplyChain) => ReactNode }) {
  const query = useSupplyChainQuery(system, good);
  if (query.isError) return <p className="lcars-query-state lcars-query-state--error" role="alert">{query.error.message}</p>;
  return query.data === undefined ? null : children(query.data);
}
