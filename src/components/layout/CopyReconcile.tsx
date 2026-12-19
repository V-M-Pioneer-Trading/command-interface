import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { agentService } from "../../api/agentService";
import { NOT_STORED_NOTE, NotStoredError, WriteTimeoutError } from "../../api/client";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { useCopyStatusQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { PillButton } from "../common/PillButton";


/**
 * The services menu's stored-copy line and its button. The line is read when the menu opens and after a press (this
 * component is mounted only while the menu is open); the button is the only thing that makes agent-service compare
 * the copy with the game: one press, one call, none from opening the menu, a poll or a retry. A press while one runs
 * sends nothing: the guard reads the mutation cache at click time (`isMutating` on the mutation key, so two clicks in
 * one task send one call and a remounted menu still sees the call). The service's own `reconciling` flag only shows a
 * line: a press then joins the running reconcile (single flight on the service).
 */
export function CopyReconcile() {
  const operator = useOperator();
  const { getToken } = operator;
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const status = useCopyStatusQuery();
  const running = useIsMutating({ mutationKey: queryKeys.reconcile() }) > 0;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.copyStatus() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.agent() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.ships() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.contracts() }),
    ]);

  const reconcile = useMutation({
    mutationKey: queryKeys.reconcile(),
    retry: false,
    // An offline pause must not send the call later.
    networkMode: "always",
    mutationFn: async () => agentService.reconcile(await getToken()),
    onSuccess: refresh,
    onError: (err: Error) => {
      // A timed-out reconcile may still have run: re-read what it moves, no success path.
      if (err instanceof WriteTimeoutError) void refresh();
      pushAlert(err.message || "Reconcile failed");
    },
  });

  const busy = running;
  const reason = gateReason(operator, SCOPE_FLEET_CONTROL);
  const lastAt = status.data?.lastReconciledAt;
  const line = status.isError
    ? status.error instanceof NotStoredError
      ? NOT_STORED_NOTE
      : "Could not read when the copy was last reconciled"
    : status.data === undefined
      ? null
      : lastAt
        ? `Last reconciled ${new Date(lastAt).toLocaleString()}`
        : "Not reconciled yet";

  return (
    <div className="lcars-system-status__copy">
      {line !== null && <p className="lcars-system-status__reconciled">{line}</p>}
      <PillButton
        accent="tan"
        disabled={reason !== undefined || busy}
        title={reason ?? (busy ? "Reconciling with the game…" : undefined)}
        onClick={() => { if (queryClient.isMutating({ mutationKey: queryKeys.reconcile() }) === 0) reconcile.mutate(); }}
      >
        {busy ? "Reconciling…" : "Reconcile with the game"}
      </PillButton>
      {status.data?.reconciling === true && <p className="lcars-system-status__reconciled">A reconcile is running</p>}
      {reason !== undefined && <p className="lcars-system-status__reason">{reason}</p>}
    </div>
  );
}
