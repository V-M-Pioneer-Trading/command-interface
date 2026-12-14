import { useMemo } from "react";
import { contractGroups, type ContractGroups } from "./contractView";
import type { QueryStateSource } from "../common/QueryState";
import { useContractsQuery } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";

/**
 * What the Contracts section and the menu's count both read: the contracts read, sorted by the one rule
 * (`contractGroups`) at the shared clock's time.
 *
 * - `read` is what `QueryState` takes. A failed read, a failed refetch with old data included, is the error, never the
 *   old list.
 * - `runningCount` is the menu's number: `null` for anything that is not an answered read, so an unknown is never
 *   drawn as 0.
 */
export function useContractGroups(): { read: QueryStateSource<ContractGroups>; runningCount: number | null } {
  const { status, data, isLoading, error } = useContractsQuery();
  const now = useNow();
  const groups = useMemo(() => (status === "success" ? contractGroups(data, now) : undefined), [status, data, now]);
  const read: QueryStateSource<ContractGroups> = { isLoading, isError: status === "error", error, data: groups };
  return { read, runningCount: groups ? groups.running.length : null };
}
