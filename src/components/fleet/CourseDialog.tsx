import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutationState } from "@tanstack/react-query";
import type { Ship } from "../../api/agentService";
import { useStoredSystemWaypointsQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { JoinedButtons } from "../common/JoinedButtons";
import { QueryState } from "../common/QueryState";
import { DestinationList } from "../ship/DestinationList";
import { leftOutReason } from "./courseRules";
import { helmRows, type HelmWaypoint } from "../ship/helmRows";
import "../autopilot/ArmDialog.css";
import "./CourseDialog.css";

const NO_WAYPOINTS: HelmWaypoint[] = [];

/**
 * The Fleet's set-course dialog (meta#295, meta#345): the destinations of ONE system at a time. `systems` is frozen by the
 * caller when the operator pressed "Set course…" (the systems of the ticked ships that may be acted on by hand, most ships
 * first; live data afterwards only drops ships, it never adds a system). A joined "System" group switches between them; the
 * first is selected. `ships` are the ticked hand-actable ships, live: each is either sent or named as left out of the selected system.
 * Native `<dialog>`, mounted only while open; its one read is the selected system's STORED waypoints (never the game).
 * Switching drops the chosen destination and sends nothing.
 */
export function CourseDialog({
  systems,
  ships,
  blockedReason,
  onConfirm,
  onClose,
}: {
  systems: readonly string[];
  ships: readonly Ship[];
  /** Why Confirm is disabled apart from the choice (no scope, a batch running), or undefined. */
  blockedReason: string | undefined;
  onConfirm: (waypoint: string, symbols: string[]) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The caller opens the dialog only with at least one system; the fallback is for `noUncheckedIndexedAccess` alone.
  const [system, setSystem] = useState(() => systems[0] ?? "");
  const query = useStoredSystemWaypointsQuery(system);
  const [destination, setDestination] = useState<string | null>(null);
  const rows = useMemo(() => helmRows(query.data?.data ?? NO_WAYPOINTS, "", false), [query.data]);
  // A destination the (live) list no longer holds is dropped.
  const chosen = rows.find((r) => r.symbol === destination)?.symbol ?? null;

  const actingShips = useMutationState({
    filters: { mutationKey: queryKeys.anyShipAction(), status: "pending" },
    // Boundary: the cache holds the variables `act` was given, typed unknown.
    select: (m) => (m.state.variables as { symbol: string }).symbol,
  });
  // A hand take or back in flight (the button's own mutation) is an action too: the batch skips that ship.
  const actingHand = useMutationState({
    filters: { mutationKey: queryKeys.anyManualControl(), status: "pending" },
    // Boundary: the key is `["manualControl", symbol]`.
    select: (m) => m.options.mutationKey?.[1],
  });
  const acting = new Set<string>([...actingShips, ...actingHand.filter((symbol) => typeof symbol === "string")]);
  const classified = ships.map((ship) => ({ ship, reason: leftOutReason(ship, system, chosen, acting) }));
  const sent = classified.filter((c) => c.reason === null).map((c) => c.ship.symbol);
  const leftOut = classified.filter((c) => c.reason !== null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const closeDialog = () => { ref.current?.close(); };

  const confirmReason = blockedReason ?? (chosen === null ? "Choose a destination" : sent.length === 0 ? "No ship can be sent" : undefined);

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
      <h2 id={titleId} className="lcars-arm-dialog__title">Set course in {system}</h2>
      <JoinedButtons
        label="System"
        accent="lavender"
        options={systems}
        value={system}
        onChange={(next) => {
          setSystem(next);
          setDestination(null);
        }}
        labelOf={(s) => `${s} ${String(ships.filter((ship) => ship.nav.systemSymbol === s).length)}`}
      />
      <p className="lcars-course-dialog__hint">A docked ship leaves the dock first.</p>
      <QueryState query={query} empty="No waypoints">
        {() => <DestinationList rows={rows} prefix={`${system}-`} chosen={chosen} onChoose={setDestination} trailing={() => null} />}
      </QueryState>
      <p className="lcars-course-dialog__ships">Sending: {sent.length === 0 ? "no ship" : sent.join(", ")}</p>
      {leftOut.length > 0 && (
        <ul className="lcars-course-dialog__left-out" aria-label="Left out">
          {leftOut.map(({ ship, reason }) => (
            <li key={ship.symbol}>{ship.symbol} left out: {reason}</li>
          ))}
        </ul>
      )}
      <div className="lcars-arm-dialog__actions">
        <button type="button" className="lcars-arm-dialog__cancel" onClick={closeDialog}>Cancel</button>
        <button
          type="button"
          className="lcars-arm-dialog__confirm"
          disabled={confirmReason !== undefined}
          title={confirmReason}
          onClick={() => {
            if (chosen === null || sent.length === 0) return;
            onConfirm(chosen, sent);
            closeDialog();
          }}
        >
          Set course ({sent.length})
        </button>
      </div>
    </dialog>
  );
}
