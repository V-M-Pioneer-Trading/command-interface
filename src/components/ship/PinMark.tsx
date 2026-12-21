import { useMutation, useQueryClient } from "@tanstack/react-query";
import { refreshIfTimedOut } from "../../api/client";
import { automationService } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { useShipTaskQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { useShipInBatch } from "../../hooks/useShipInBatch";
import { nonEmpty } from "../../utils/nonEmpty";
import { pinWords } from "../fleet/fleetView";
import { PillButton } from "../common/PillButton";

/**
 * A pinned ship's mark and its Release button (meta#192); renders nothing for a ship without a pin. One `unpinShip`
 * through a mutation like `ManualControlButton`: disabled with the reason without `fleet:control` and while the ship is
 * in a running Fleet batch; success re-reads only the all-ships task read.
 */
export function PinMark({ symbol }: { symbol: string }) {
  const operator = useOperator();
  const { getToken } = operator;
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const { data: task } = useShipTaskQuery(symbol);
  const inBatch = useShipInBatch(symbol);
  const refreshTasks = () => queryClient.invalidateQueries({ queryKey: queryKeys.shipTasks() });
  const mutation = useMutation({
    mutationFn: async () => automationService.unpinShip(symbol, await getToken()),
    onSuccess: refreshTasks,
    onError: (err) => {
      refreshIfTimedOut(err, refreshTasks);
      pushAlert(nonEmpty(err.message) ?? "Releasing the ship failed");
    },
  });
  if (!task?.pinnedKind) return null;
  const reason = gateReason(operator, SCOPE_FLEET_CONTROL) ?? (mutation.isPending || inBatch ? "Another action is running" : undefined);
  return (
    <span className="lcars-pin">
      <span className="lcars-pin__mark">{pinWords(task.pinnedKind, task.manual, task.unable)}</span>
      <PillButton accent="tan" disabled={reason !== undefined} title={reason} onClick={() => { mutation.mutate(); }}>
        Release
      </PillButton>
    </span>
  );
}
