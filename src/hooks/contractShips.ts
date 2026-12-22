import type { ShipTask } from "../api/automationService";

/**
 * The ships that fly each contract, from the shared all-ships task read: every ship whose task has that `contractId`, in
 * the read's order. `undefined` is "not answered": the read is pending or failed (a failed refetch with old data
 * included). `null` data is the 404, answered: nobody flies anything.
 */
export type ShipsByContract = ReadonlyMap<string, readonly string[]> | undefined;
export function shipsByContract(tasks: readonly ShipTask[] | null | undefined, status: "pending" | "error" | "success"): ShipsByContract {
  if (status !== "success" || tasks === undefined) return undefined;
  const byContract = new Map<string, string[]>();
  for (const { contractId, shipSymbol } of tasks ?? []) {
    if (contractId === null) continue;
    byContract.set(contractId, [...(byContract.get(contractId) ?? []), shipSymbol]);
  }
  return byContract;
}
