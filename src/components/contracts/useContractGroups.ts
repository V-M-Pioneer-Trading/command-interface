import { useMemo } from "react";
import { useOperator } from "../../context/OperatorContext";
import { contractGroups, type ContractGroups } from "./contractView";
import type { QueryStateSource } from "../common/QueryState";
import { useContractsQuery } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";

/**
 * What the Contracts section and the menu's count both read: the contracts read, sorted by the one rule
 * (`contractGroups`) at the shared clock's time.
 *
 * - `read` is what `QueryState` takes. Signed out counts as never asked, even with contracts still in the cache (a
 *   sign-out does not clear it): the section says "Sign in" and shows nothing old. A failed read, a failed refetch
 *   with old data included, is the error, never the old list.
 * - `runningCount` is the menu's number: `null` for anything that is not an answered, signed-in read, so an
 *   unknown is never drawn as 0.
 */
export function useContractGroups(): { read: QueryStateSource<ContractGroups>; runningCount: number | null } {
  const { isSignedIn } = useOperator();
  const { status, data, isLoading, error } = useContractsQuery();
  const now = useNow();
  const groups = useMemo(
    () => (isSignedIn && status === "success" ? contractGroups(data, now) : undefined),
    [isSignedIn, status, data, now],
  );
  const read: QueryStateSource<ContractGroups> = isSignedIn
    ? { isLoading, isError: status === "error", error, data: groups }
    : { data: undefined };
  return { read, runningCount: groups ? groups.running.length : null };
}
