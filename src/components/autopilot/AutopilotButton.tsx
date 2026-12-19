import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { WriteTimeoutError } from "../../api/client";
import { automationService } from "../../api/automationService";
import type { AutopilotMode } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { queryKeys } from "../../hooks/queryKeys";
import { autopilotHref } from "../../routing/route";
import { useAutopilotStatusQuery } from "../../hooks/queries";
import { BandMenu } from "../common/BandMenu";
import { ArmDialog } from "./ArmDialog";
import { ACTION_LABEL, type AutopilotAction } from "./autopilotView";
import { useAutopilotFacts, useAutopilotView } from "./useAutopilotFacts";
import "./AutopilotButton.css";

const ARM_FAILED = "Failed to arm autopilot";

/**
 * The autopilot's writes, in today's sequence: `await getToken()` → the service call → the status invalidation
 * RETURNED, so the mutation stays pending until the refetch lands and a second click cannot hit a stale state →
 * `pushAlert` on error. One `busy` flag for all of them. Arming carries no credential (auth-design.md decision
 * 5): st-gateway injects the game token, the mode is the only input and the session proves you may arm.
 */
function useAutopilotControls() {
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const { getToken } = useOperator();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.autopilotStatus() });

  // A timed-out call may have landed: re-read the status, no success path.
  const onFail = (err: Error, fallback: string) => {
    if (err instanceof WriteTimeoutError) void invalidate();
    pushAlert(err.message || fallback);
  };

  const armMutation = useMutation({
    mutationFn: async (mode: AutopilotMode) => automationService.arm(mode, await getToken()),
    onSuccess: invalidate,
    onError: (err: Error) => { onFail(err, ARM_FAILED); },
  });
  const pauseMutation = useMutation({
    mutationFn: async () => automationService.pause(await getToken()),
    onSuccess: invalidate,
    onError: (err: Error) => { onFail(err, "Failed to pause autopilot"); },
  });
  const abortMutation = useMutation({
    mutationFn: async () => automationService.abort(await getToken()),
    onSuccess: invalidate,
    onError: (err: Error) => { onFail(err, "Failed to abort autopilot"); },
  });

  return {
    busy: armMutation.isPending || pauseMutation.isPending || abortMutation.isPending,
    // The arm dialog is modal and covers the alert stack, so it shows its own failure.
    armError: armMutation.error ? armMutation.error.message || ARM_FAILED : null,
    arm: (mode: AutopilotMode, onDone?: () => void) => {
      armMutation.mutate(mode, onDone ? { onSuccess: onDone } : undefined);
    },
    // A failure belongs to the attempt that made it: the dialog clears it when it opens (Arm… is disabled while a request is pending, so that never drops `busy`).
    resetArm: () => { armMutation.reset(); },
    pause: () => { pauseMutation.mutate(); },
    abort: () => { abortMutation.mutate(); },
  };
}

/** What the open menu reads: earnings and open problems, as the Overview band shows them. Mounted only while the menu is open. */
function MenuFacts() {
  const { creditsPerHour, openProblems } = useAutopilotFacts();
  return (
    <dl className="lcars-autopilot__facts">
      <dt>Earnings</dt>
      <dd>{creditsPerHour}</dd>
      <dt>Open problems</dt>
      <dd>{openProblems}</dd>
    </dl>
  );
}

/**
 * The band's autopilot button: its colour and label are the state; a click opens the menu (state in words,
 * earnings, open problems, the actions that apply). Arm… and Go live… open the dialog; Pause, Resume and Abort
 * are single clicks and keep the menu open. Controls render disabled with the reason, never hidden.
 */
export function AutopilotButton() {
  const { data: status } = useAutopilotStatusQuery();
  const operator = useOperator();
  const controls = useAutopilotControls();
  const view = useAutopilotView();
  const rootRef = useRef<HTMLDivElement>(null);
  // null = closed; otherwise the mode the dialog opens with.
  const [dialogMode, setDialogMode] = useState<AutopilotMode | null>(null);

  const scopeReason = gateReason(operator, SCOPE_FLEET_CONTROL);

  const click = (action: AutopilotAction, close: () => void) => {
    switch (action) {
      case "arm":
        close();
        controls.resetArm();
        setDialogMode("shadow");
        break;
      case "goLive":
        close();
        controls.resetArm();
        setDialogMode("live");
        break;
      case "pause":
        controls.pause();
        break;
      case "abort":
        controls.abort();
        break;
      case "resume":
        // Offered only with a known mode (autopilotView), so this arms in the mode the status reports.
        if (status?.mode) controls.arm(status.mode);
        break;
    }
  };

  const closeDialog = () => {
    // No reset here: closing while the POST is in flight must not drop `busy`. A failure is cleared when the next dialog opens.
    setDialogMode(null);
    rootRef.current?.querySelector<HTMLElement>(".lcars-autopilot__trigger")?.focus();
  };

  return (
    <div ref={rootRef} className={`lcars-autopilot lcars-autopilot--${view.tone}`}>
      <BandMenu trigger={<>{view.label} <span aria-hidden="true">▾</span></>} triggerClassName="lcars-autopilot__trigger">
        {(close) => (
          <>
            <strong className="lcars-autopilot__headline">{view.headline}</strong>
            <span className="lcars-autopilot__line">{view.line}</span>
            {scopeReason && <p className="lcars-autopilot__gated">{scopeReason}</p>}
            <MenuFacts />
            {view.actions.length > 0 && (
              <div className="lcars-autopilot__actions">
                {view.actions.map((action) => (
                  <button
                    key={action}
                    type="button"
                    className={`lcars-autopilot__action lcars-autopilot__action--${action}`}
                    disabled={controls.busy || scopeReason !== undefined}
                    title={scopeReason}
                    onClick={() => { click(action, close); }}
                  >
                    {ACTION_LABEL[action]}
                  </button>
                ))}
              </div>
            )}
            {/* The popover closes only on Escape or a press outside, so the link closes it itself. */}
            <a className="lcars-autopilot__page" href={autopilotHref("status")} onClick={close}>
              Open the autopilot page ›
            </a>
          </>
        )}
      </BandMenu>
      {dialogMode && (
        <ArmDialog
          initialMode={dialogMode}
          busy={controls.busy}
          error={controls.armError}
          onConfirm={controls.arm}
          onClose={closeDialog}
        />
      )}
    </div>
  );
}
