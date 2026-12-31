import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { automationService } from "../api/automationService";
import { useOperator } from "../context/OperatorContext";
import { queryKeys } from "./queryKeys";

/**
 * One press of "Ships that work on it": one PUT, no retry, no optimistic number. The press stays under way until the
 * project is read back, after a failure too (the write may have landed).
 */
export function useSetConstructionShips(systemSymbol: string) {
  const queryClient = useQueryClient();
  const { getToken } = useOperator();
  const mutationKey = queryKeys.constructionShips(systemSymbol);
  const readsAnswered = () => queryClient.getQueryState(queryKeys.constructionProject(systemSymbol))?.dataUpdateCount;
  const mutation = useMutation({
    mutationKey,
    retry: false,
    networkMode: "always",
    // Answers how many project reads had answered when the PUT returned: a later one has read the number back.
    mutationFn: async (ships: number) => {
      await automationService.setConstructionShips(systemSymbol, ships, await getToken());
      return readsAnswered();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.constructionProject(systemSymbol) }),
  });
  const running = useIsMutating({ mutationKey }) > 0;
  const press = (ships: number) => {
    if (queryClient.isMutating({ mutationKey }) > 0) return;
    mutation.mutate(ships);
  };
  return { press, running, unanswered: mutation.isSuccess && mutation.data === readsAnswered(), error: mutation.error === null ? null : mutation.error.message };
}
