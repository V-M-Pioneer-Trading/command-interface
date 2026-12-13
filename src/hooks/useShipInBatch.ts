import { useMutationState } from "@tanstack/react-query";
import { queryKeys } from "./queryKeys";

/**
 * Whether a ship is in the running Fleet batch (meta#295, meta#196): its own panels lock while it is, so a hand action
 * cannot race the batch. Read from the mutation cache, so a screen that mounted while the batch runs is locked too.
 */
export function useShipInBatch(symbol: string | null): boolean {
  const running = useMutationState({
    filters: { mutationKey: queryKeys.fleetBatch(), status: "pending" },
    // Boundary: the cache holds the variables `run` was given, typed unknown.
    select: (m) => (m.state.variables as { ships: { symbol: string }[] }).ships.map((s) => s.symbol),
  });
  return symbol !== null && running.some((symbols) => symbols.includes(symbol));
}
