import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { WriteTimeoutError } from "../../api/client";
import { automationService } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { useShipTaskQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { useShipInBatch } from "../../hooks/useShipInBatch";
import { nonEmpty } from "../../utils/nonEmpty";
import { PillButton } from "../common/PillButton";

export const TAKE_LABEL = "Take manual control";
export const BACK_LABEL = "Back to autopilot";

/**
 * The per-ship switch (meta#191): "Take manual control" while the ship is not manual, "Back to autopilot" while it is.
 * It is not one of `useShipActions`' hand controls: it is the way out of the lock, so it is never locked by it. It needs
 * `fleet:control` (disabled with the reason in `title` without it, and signed out). Success re-reads the all-ships task
 * read, which both screens' controls unlock from; a failure is an alert.
 */
export function ManualControlButton({ symbol }: { symbol: string }) {
  const operator = useOperator();
  const { getToken } = operator;
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const { data: task } = useShipTaskQuery(symbol);
  const manual = task?.manual === true;

  const mutation = useMutation({
    mutationKey: queryKeys.manualControl(symbol),
    mutationFn: async (take: boolean) => {
      const token = await getToken();
      return take ? automationService.takeManualControl(symbol, token) : automationService.returnToAutopilot(symbol, token);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.shipTasks() }),
    onError: (err, take) => {
      // A timed-out press may have landed: re-read the tasks, no success alert.
      if (err instanceof WriteTimeoutError) void queryClient.invalidateQueries({ queryKey: queryKeys.shipTasks() });
      pushAlert(nonEmpty(err.message) ?? (take ? "Taking manual control failed" : "Handing back to autopilot failed"));
    },
  });

  // A ship in a running Fleet batch (meta#295) is busy: the batch is about to write to it.
  const inBatch = useShipInBatch(symbol);
  // Read from the mutation cache by key, not `mutation.isPending`: a remounted button (ship switch) is still busy.
  const pressing = useIsMutating({ mutationKey: queryKeys.manualControl(symbol) }) > 0;
  const reason = gateReason(operator, SCOPE_FLEET_CONTROL) ?? (pressing || inBatch ? "Another action is running" : undefined);
  return (
    <PillButton
      accent="tan"
      disabled={reason !== undefined}
      title={reason}
      onClick={() => { mutation.mutate(!manual); }}
    >
      {manual ? BACK_LABEL : TAKE_LABEL}
    </PillButton>
  );
}
