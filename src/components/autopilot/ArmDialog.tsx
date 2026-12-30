import { useEffect, useId, useRef, useState } from "react";
import type { AutopilotMode } from "../../api/automationService";
import { useAnomaliesDigestQuery, useKnobsQuery, usePlannerModelQuery } from "../../hooks/queries";
import { RESERVE_FLOOR_KNOB } from "./knobCatalogue";
import { splitProblems } from "./openProblems";
import "./ArmDialog.css";

const BELIEFS = ["fuel", "overhead", "speed", "creditsPerCycle"] as const;

/** What is read from data for "Before you go live". Each read is its own line, so one failing hides nothing else. */
function useLiveWarnings(): string[] {
  const knobs = useKnobsQuery();
  const model = usePlannerModelQuery();
  const digest = useAnomaliesDigestQuery();
  const lines: string[] = [];

  // `undefined` = pending, a rejection = failed, `null` = the route is not enabled here: nobody checked, so say so.
  const floor = knobs.data?.find((k) => k.name === RESERVE_FLOOR_KNOB);
  if (!floor) lines.push("Could not check reserve floor");
  else if (floor.value === 0) lines.push(`Reserve floor is off (${RESERVE_FLOOR_KNOB} = 0)`);

  const planner = model.data;
  if (!planner) lines.push("Could not check planner beliefs");
  else {
    const assumed = BELIEFS.filter((b) => planner.provenance[b] === "prior").length;
    if (assumed === BELIEFS.length) lines.push(`All ${String(BELIEFS.length)} planner beliefs are still assumed`);
    else if (assumed > 0) lines.push(`${String(assumed)} of ${String(BELIEFS.length)} planner beliefs are still assumed`);
  }

  if (!digest.data) lines.push("Could not check open problems");
  else {
    const open = splitProblems(digest.data.anomalies).open.length;
    if (open > 0) lines.push(`${String(open)} open problem${open === 1 ? "" : "s"}`);
  }
  return lines;
}

function LiveWarnings() {
  const lines = useLiveWarnings();
  if (lines.length === 0) return null;
  return (
    <div className="lcars-arm-dialog__warnings">
      <strong>Before you go live</strong>
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>
  );
}

/**
 * The Arm… / Go live… dialog: Shadow or Live, the warnings for Live, Cancel and a confirm that names the choice.
 * Native `<dialog>`: `showModal()` gives the top layer, the focus trap and an inert background. Mount it only
 * while it should be open; `onClose` fires on the native `close` event (Cancel, Escape, confirm), which is the
 * one thing that says it is closed (a bare `cancel` is not enough: Chrome can close on Escape without it).
 */
export function ArmDialog({
  initialMode,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  initialMode: AutopilotMode;
  busy: boolean;
  /** The last arm's failure: the dialog is modal and covers the alert stack, so it says so itself. */
  error: string | null;
  /** Starts the arm. Call `done` on success; on error leave the dialog open. */
  onConfirm: (mode: AutopilotMode, done: () => void) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<AutopilotMode>(initialMode);
  const titleId = useId();
  const groupName = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const closeDialog = () => { ref.current?.close(); };

  return (
    <dialog
      ref={ref}
      className="lcars-arm-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Our own path to close(), so Escape does the same in every browser and in tests.
        e.preventDefault();
        closeDialog();
      }}
    >
      <h2 id={titleId} className="lcars-arm-dialog__title">Arm the autopilot</h2>
      <fieldset className="lcars-arm-dialog__modes">
      <legend className="lcars-arm-dialog__legend">Mode</legend>
      <label className={`lcars-arm-dialog__choice lcars-arm-dialog__choice--shadow${mode === "shadow" ? " is-chosen" : ""}`}>
        <input type="radio" name={groupName} checked={mode === "shadow"} onChange={() => { setMode("shadow"); }} />
        <strong>Shadow</strong>
        <span>Plans and logs every decision. Sends nothing.</span>
      </label>
      <label className={`lcars-arm-dialog__choice lcars-arm-dialog__choice--live${mode === "live" ? " is-chosen" : ""}`}>
        <input type="radio" name={groupName} checked={mode === "live"} onChange={() => { setMode("live"); }} />
        <strong>Live</strong>
        <span>Sends real orders to the fleet and spends credits.</span>
      </label>
      </fieldset>
      {mode === "live" && <LiveWarnings />}
      {error && <p role="alert" className="lcars-arm-dialog__error">{error}</p>}
      <div className="lcars-arm-dialog__actions">
        <button type="button" className="lcars-arm-dialog__cancel" onClick={closeDialog}>
          Cancel
        </button>
        <button
          type="button"
          className="lcars-arm-dialog__confirm"
          disabled={busy}
          title={busy ? "Waiting for the autopilot to answer" : undefined}
          onClick={() => { onConfirm(mode, closeDialog); }}
        >
          {mode === "live" ? "Arm live" : "Arm shadow"}
        </button>
      </div>
    </dialog>
  );
}
