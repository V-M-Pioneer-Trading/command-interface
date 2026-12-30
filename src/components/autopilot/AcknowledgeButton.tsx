import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { automationService } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { queryKeys } from "../../hooks/queryKeys";
import { nonEmpty } from "../../utils/nonEmpty";
import { PillButton } from "../common/PillButton";

/**
 * "Acknowledge" on an open problem, "Open again" on an acknowledged one (meta#514): one press, one call, no dialog. It
 * writes nothing into the cache: the digest is read again (after a failure too) and only that read moves the problem and
 * the counts. The press stays held until then; it is read from the mutation cache, so a remounted button is still busy.
 */
export function AcknowledgeButton({ dedupeKey, acknowledged }: { dedupeKey: string; acknowledged: boolean }) {
  const operator = useOperator();
  const { getToken } = operator;
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const mutationKey = queryKeys.acknowledge(dedupeKey);
  const mutation = useMutation({
    mutationKey,
    mutationFn: async (back: boolean) => {
      const token = await getToken();
      return back ? automationService.unacknowledgeAnomaly(dedupeKey, token) : automationService.acknowledgeAnomaly(dedupeKey, token);
    },
    onError: (err, back) => {
      pushAlert(`${back ? "Open again" : "Acknowledge"} failed: ${nonEmpty(err.message) ?? "no answer"}`);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.anomaliesDigest() }),
  });
  const pressing = useIsMutating({ mutationKey }) > 0;
  const reason = gateReason(operator, SCOPE_FLEET_CONTROL);
  return (
    <PillButton
      accent="tan"
      disabled={reason !== undefined || pressing}
      title={reason}
      onClick={() => {
        // The disabled state shows only after a render: a second click in the same instant is held back here.
        if (queryClient.isMutating({ mutationKey }) === 0) mutation.mutate(acknowledged);
      }}
    >
      {acknowledged ? "Open again" : "Acknowledge"}
    </PillButton>
  );
}
