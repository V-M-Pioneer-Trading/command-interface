import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { agentService } from "../../api/agentService";
import { useAlerts } from "../../context/AlertContext";
import { NO_CONTROL_SCOPE_REASON, SCOPE_FLEET_CONTROL, useOperator } from "../../context/OperatorContext";
import { useCopyStatusQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { PillButton } from "../common/PillButton";

const SIGNED_OUT_REASON = "Sign in as an operator to reconcile with the game.";

/**
 * The services menu's stored-copy line and its button. The line is read when the menu opens and after a press (this
 * component is mounted only while the menu is open); the button is the only thing that makes agent-service compare
 * the copy with the game: one press, one call, none from opening the menu, a poll or a retry. A press while one runs
 * sends nothing: the button is disabled by the mutation key (a remounted menu still sees it) and by the service's own
 * `reconciling` flag.
 */
export function CopyReconcile() {
  const { isSignedIn, can, getToken } = useOperator();
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const status = useCopyStatusQuery();
  const running = useIsMutating({ mutationKey: queryKeys.reconcile() }) > 0;

  const reconcile = useMutation({
    mutationKey: queryKeys.reconcile(),
    retry: false,
    // An offline pause must not send the call later.
    networkMode: "always",
    mutationFn: async () => agentService.reconcile(await getToken()),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.copyStatus() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.agent() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.ships() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.contracts() }),
      ]),
    onError: (err: Error) => { pushAlert(err.message || "Reconcile failed"); },
  });

  const busy = running || status.data?.reconciling === true;
  const reason = can(SCOPE_FLEET_CONTROL) ? undefined : isSignedIn ? NO_CONTROL_SCOPE_REASON : SIGNED_OUT_REASON;
  const lastAt = status.data?.lastReconciledAt;
  const line = status.data === undefined ? null : lastAt ? `Last reconciled ${new Date(lastAt).toLocaleString()}` : "Not reconciled yet";

  return (
    <div className="lcars-system-status__copy">
      {line !== null && <p className="lcars-system-status__reconciled">{line}</p>}
      <PillButton
        accent="tan"
        disabled={reason !== undefined || busy}
        title={reason ?? (busy ? "Reconciling with the game…" : undefined)}
        onClick={() => { if (!busy) reconcile.mutate(); }}
      >
        {busy ? "Reconciling…" : "Reconcile with the game"}
      </PillButton>
      {reason !== undefined && <p className="lcars-system-status__reason">{reason}</p>}
    </div>
  );
}
