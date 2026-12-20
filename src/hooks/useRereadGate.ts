import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { navigationService } from "../api/navigationService";
import { useOperator } from "../context/OperatorContext";
import { queryKeys } from "./queryKeys";

/**
 * "Re-read gate" (meta#351): one press is one POST, which spends at most 2 game calls. No retry, ever. A READ invalidates
 * the known-systems list (store-only) and nothing else: never `systemWaypoints`, whose `staleTime: Infinity` read would
 * re-walk the whole system on a refetch and break the 2-call bound.
 * The in-flight state is the mutation cache's, so a remounted dialog still sees it; a press while one runs is refused.
 */
export function useRereadGate(systemSymbol: string) {
  const queryClient = useQueryClient();
  const { getToken } = useOperator();
  const mutation = useMutation({
    mutationKey: queryKeys.rereadGate(),
    retry: false,
    networkMode: "always",
    mutationFn: async () => navigationService.rereadGate(systemSymbol, await getToken()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.knownSystems() }),
  });
  const running = useIsMutating({ mutationKey: queryKeys.rereadGate() }) > 0;
  const press = () => {
    if (queryClient.isMutating({ mutationKey: queryKeys.rereadGate() }) > 0) return;
    mutation.mutate();
  };
  return { press, running, answer: mutation.data, error: mutation.error };
}
