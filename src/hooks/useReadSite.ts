import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, refreshIfTimedOut } from "../api/client";
import { navigationService } from "../api/navigationService";
import { useOperator } from "../context/OperatorContext";
import { queryKeys } from "./queryKeys";

const CONFLICT = "Not read: the waypoint is not under construction, or the game universe was reset.";

/**
 * "Read site" / "Read again" (meta#521), the pattern of "Re-read gate": one press is one POST and one game call, never
 * automatic, no retry. The answer is the stored site after the read, so it goes into the cache of the store read; a
 * store read that started before it is cancelled. A press while one runs is refused.
 */
export function useReadSite(waypointSymbol: string) {
  const queryClient = useQueryClient();
  const { getToken } = useOperator();
  const key = queryKeys.construction(waypointSymbol);
  const mutation = useMutation({
    mutationKey: queryKeys.readSite(waypointSymbol),
    retry: false,
    networkMode: "always",
    mutationFn: async () => navigationService.readConstructionSite(waypointSymbol, await getToken()),
    onSuccess: async (answer) => {
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, answer);
      // The system's construction project is built from the stored site (meta#590).
      void queryClient.invalidateQueries({ queryKey: queryKeys.constructionProject() });
    },
    onError: (err) => { refreshIfTimedOut(err, () => queryClient.invalidateQueries({ queryKey: key })); },
  });
  const running = useIsMutating({ mutationKey: queryKeys.readSite(waypointSymbol) }) > 0;
  const press = () => {
    if (queryClient.isMutating({ mutationKey: queryKeys.readSite(waypointSymbol) }) > 0) return;
    mutation.mutate();
  };
  const { error } = mutation;
  const words = error === null ? null : error instanceof ApiError && error.status === 409 ? CONFLICT : error.message;
  return { press, running, error: words };
}
