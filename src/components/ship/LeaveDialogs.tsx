import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { Ship } from "../../api/agentService";
import { SCOPE_UNIVERSE_REFRESH, gateReason, useOperator } from "../../context/OperatorContext";
import { useStoredSystemWaypointsQuery } from "../../hooks/queries";
import { useRereadGate } from "../../hooks/useRereadGate";
import { DestinationList } from "./DestinationList";
import { helmRows, type HelmWaypoint } from "./helmRows";
import { NO_CONNECTIONS_KNOWN, rereadShown, rereadWords, type JumpTarget, type WarpTarget } from "./leaveSystem";
import "../autopilot/ArmDialog.css";
import "../fleet/CourseDialog.css";

const NO_WAYPOINTS: HelmWaypoint[] = [];

/** The shell both dialogs share: a native `<dialog>` mounted only while open, Escape and Cancel close it and send nothing. */
export function ConfirmDialog({
  title,
  confirmLabel,
  confirmReason,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  confirmLabel: string;
  /** Why Confirm is disabled, or undefined. */
  confirmReason: string | undefined;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const closeDialog = () => { ref.current?.close(); };
  return (
    <dialog
      ref={ref}
      className="lcars-arm-dialog lcars-course-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        closeDialog();
      }}
    >
      <h2 id={titleId} className="lcars-arm-dialog__title">{title}</h2>
      {children}
      <div className="lcars-arm-dialog__actions">
        <button type="button" className="lcars-arm-dialog__cancel" onClick={closeDialog}>Cancel</button>
        <button
          type="button"
          className="lcars-arm-dialog__confirm"
          disabled={confirmReason !== undefined}
          title={confirmReason}
          onClick={() => {
            onConfirm();
            closeDialog();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

/**
 * "Re-read gate" (meta#351): one press re-reads this system's gate from the game, at most 2 calls, never automatic. It is a
 * plain button, not the dialog's Confirm (which closes the dialog). Drawn disabled with the reason without `universe:refresh`,
 * and while a re-read runs; the answer, or the error, is written under it.
 */
function RereadGate({ system }: { system: string }) {
  const operator = useOperator();
  const { press, running, answer, error } = useRereadGate(system);
  const reason = gateReason(operator, SCOPE_UNIVERSE_REFRESH);
  return (
    <div className="lcars-course-dialog__ships">
      <button type="button" className="lcars-arm-dialog__cancel" disabled={reason !== undefined || running} title={reason} onClick={press}>
        Re-read gate
      </button>
      {error ? (
        <p className="lcars-course-dialog__hint" role="alert">{error.message}</p>
      ) : answer ? (
        <p className="lcars-course-dialog__hint" role="status">{rereadWords(answer)}</p>
      ) : null}
    </div>
  );
}

/**
 * Jump: the connections of the gate the ship is at, from stored data (the list is the caller's). No cost is shown before
 * the call (the game prices the antimatter in its answer). Nothing is sent before Confirm. An empty list, or a target with
 * no stored gate, offers the gate re-read (the only call this dialog makes before Confirm, and only on its own press).
 */
export function JumpDialog({
  ship,
  targets,
  blockedReason,
  onConfirm,
  onClose,
}: {
  ship: Ship;
  targets: readonly JumpTarget[];
  blockedReason: string | undefined;
  onConfirm: (gate: string) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = targets.find((t) => t.system === picked && t.gate !== null) ?? null;
  const reason = blockedReason ?? (chosen === null ? "Choose a system" : undefined);
  return (
    <ConfirmDialog
      title={`Jump ${ship.symbol} from ${ship.nav.systemSymbol}`}
      confirmLabel={chosen ? `Jump to ${chosen.system}` : "Jump"}
      confirmReason={reason}
      onConfirm={() => { if (chosen?.gate) onConfirm(chosen.gate); }}
      onClose={onClose}
    >
      <p className="lcars-course-dialog__hint">Connections of this system's gate. A jump buys antimatter at the market price; the game states the price in its answer.</p>
      {targets.length === 0 && <p className="lcars-course-dialog__hint">{NO_CONNECTIONS_KNOWN}</p>}
      <ul className="lcars-ship__helm-list">
        {targets.map((t) => (
          <li key={t.system}>
            <button
              type="button"
              className={`lcars-ship__dest${t.system === chosen?.system ? " is-chosen" : ""}`}
              aria-pressed={t.system === chosen?.system}
              disabled={t.gate === null}
              title={t.gate === null ? "Gate not read yet" : undefined}
              onClick={() => { setPicked(t.system); }}
            >
              <span className="lcars-ship__dest-name">{t.system}</span>
              <span className="lcars-ship__dest-dist">{t.gate ?? "gate not read yet"}</span>
            </button>
          </li>
        ))}
      </ul>
      {rereadShown(targets) && <RereadGate system={ship.nav.systemSymbol} />}
    </ConfirmDialog>
  );
}

/**
 * Warp: pick a charted system (nearest first), then one of its stored waypoints, then Confirm. The fuel and the drive
 * range are a hint only: the game decides what a warp costs and whether the ship can make it. The waypoints are read with
 * no token, so a miss never reaches the game. Nothing is sent before Confirm.
 */
export function WarpDialog({
  ship,
  targets,
  range,
  blockedReason,
  onConfirm,
  onClose,
}: {
  ship: Ship;
  targets: readonly WarpTarget[];
  /** The warp drive module's `range`, or null. */
  range: number | null;
  blockedReason: string | undefined;
  onConfirm: (waypoint: string) => void;
  onClose: () => void;
}) {
  const [system, setSystem] = useState<string | null>(null);
  const [waypoint, setWaypoint] = useState<string | null>(null);
  const query = useStoredSystemWaypointsQuery(system);
  const rows = useMemo(() => helmRows(query.data?.data ?? NO_WAYPOINTS, "", false), [query.data]);
  const chosen = rows.find((r) => r.symbol === waypoint)?.symbol ?? null;
  const distance = targets.find((t) => t.system === system)?.distance ?? null;
  const reason = blockedReason ?? (system === null ? "Choose a system" : chosen === null ? "Choose a waypoint" : undefined);

  return (
    <ConfirmDialog
      title={`Warp ${ship.symbol} from ${ship.nav.systemSymbol}`}
      confirmLabel={chosen ? `Warp to ${chosen}` : "Warp"}
      confirmReason={reason}
      onConfirm={() => { if (chosen) onConfirm(chosen); }}
      onClose={onClose}
    >
      <p className="lcars-course-dialog__hint">
        Fuel {String(ship.fuel.current)}/{String(ship.fuel.capacity)}
        {range === null ? "" : ` · drive range ${String(range)}`} (a hint: the game decides what a warp costs).
      </p>
      {system === null ? (
        <ul className="lcars-ship__helm-list" aria-label="Charted systems">
          {targets.map((t) => (
            <li key={t.system}>
              <button type="button" className="lcars-ship__dest" onClick={() => { setSystem(t.system); setWaypoint(null); }}>
                <span className="lcars-ship__dest-name">{t.system}</span>
                <span className="lcars-ship__dest-dist">{t.distance === null ? "—" : `${String(t.distance)} units`}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className="lcars-course-dialog__ships">
            {system}
            {distance === null ? "" : ` · ${String(distance)} units away`}{" "}
            <button type="button" className="lcars-arm-dialog__cancel" onClick={() => { setSystem(null); setWaypoint(null); }}>Change system</button>
          </p>
          {query.isPending ? (
            <p className="lcars-course-dialog__hint">Loading…</p>
          ) : query.isError || rows.length === 0 ? (
            <p className="lcars-course-dialog__hint">Waypoints of this system are not stored</p>
          ) : (
            <DestinationList rows={rows} prefix={`${system}-`} chosen={chosen} onChoose={setWaypoint} trailing={() => null} />
          )}
        </>
      )}
    </ConfirmDialog>
  );
}
