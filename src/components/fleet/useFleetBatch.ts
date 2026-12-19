import { useEffect, useRef } from "react";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { automationService, type PinKind } from "../../api/automationService";
import type { Ship } from "../../api/agentService";
import { useAlerts } from "../../context/AlertContext";
import { useOperator } from "../../context/OperatorContext";
import { navigateShip } from "../../hooks/navigateShip";
import { queryKeys } from "../../hooks/queryKeys";
import { nonEmpty } from "../../utils/nonEmpty";
import { BACK_LABEL, TAKE_LABEL } from "../ship/ManualControlButton";

export type BatchKind = "take" | "back" | "course" | "pin" | "unpin";

/** A SNAPSHOT built at the press: symbols and the waypoint, never recomputed from live state. */
export interface BatchJob {
  kind: BatchKind;
  ships: { symbol: string }[];
  /** Set course only: the destination. */
  waypoint?: string;
  /** Pin only: the kind of work. */
  pinKind?: PinKind;
}

export interface BatchResult {
  done: number;
  failed: { symbol: string; message: string }[];
  /** Ships that got a write (a failed call may have landed). */
  attempted: number;
}

export const BUSY_REASON = "Another action is running";
const SIGNED_OUT = "Not sent: signed out";
const LABELS: Record<BatchKind, string> = { take: TAKE_LABEL, back: BACK_LABEL, course: "Set course", pin: "Move to", unpin: "Leave it to the autopilot" };

const messageOf = (err: unknown, fallback: string) => nonEmpty(err instanceof Error ? err.message : "") ?? fallback;

/**
 * The Fleet group runner (meta#295): one mutation, ships ONE AFTER THE OTHER (the gateway shares one rate budget, so
 * parallel is no faster, and orbit-then-navigate needs its order per ship). Fixed choices, no knobs: no concurrency,
 * no batch size, no cancel. One call per ship (take / back: one; course: one navigate, a docked ship's orbit first; pin / unpin: one write), only on the press; no read per ship, no retry, no polling.
 *
 * `mutationFn` never throws: a failed ship is recorded and the loop goes on. Everything it needs comes from the job
 * or from refs/the cache, never from render state (the options are frozen when `mutate` starts). A course job
 * re-reads each ship from the `ships` cache (no network) at its turn.
 */
export function useFleetBatch() {
  const { getToken } = useOperator();
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  // The batch outlives renders: a sign-out mid-batch must reach the loop.
  const getTokenRef = useRef(getToken);
  useEffect(() => { getTokenRef.current = getToken; });

  const refresh = (job: BatchJob) => {
    // One refresh per batch, `void` so the batch is not pending until the refetch ends. A take changes no ship, a navigate no task.
    void queryClient.invalidateQueries({ queryKey: job.kind === "course" ? queryKeys.ships() : queryKeys.shipTasks() });
  };

  const mutation = useMutation({
    mutationKey: queryKeys.fleetBatch(),
    // The mutationFn never throws (a failed ship is recorded), so this only guards a future change.
    retry: false,
    // An offline pause must not fire the writes later.
    networkMode: "always",
    mutationFn: async (job: BatchJob): Promise<BatchResult> => {
      const failed: BatchResult["failed"] = [];
      let done = 0;
      let attempted = 0;
      for (const [index, { symbol }] of job.ships.entries()) {
        try {
          const token = await getTokenRef.current();
          if (token === null) {
            for (const rest of job.ships.slice(index)) failed.push({ symbol: rest.symbol, message: SIGNED_OUT });
            break;
          }
          // A hand take or back for this ship is in flight (the button's own mutation): a second call would race it.
          if (queryClient.isMutating({ mutationKey: queryKeys.manualControl(symbol) }) > 0) {
            failed.push({ symbol, message: BUSY_REASON });
            continue;
          }
          if (job.kind === "course") {
            const waypoint = job.waypoint ?? "";
            const current = queryClient.getQueryData<Ship[]>(queryKeys.ships())?.find((s) => s.symbol === symbol);
            const skip =
              current === undefined
                ? "Not in the fleet"
                : current.nav.status === "IN_TRANSIT"
                  ? "In transit"
                  : current.nav.waypointSymbol === waypoint
                    ? `Already at ${waypoint}`
                    : queryClient.isMutating({ mutationKey: queryKeys.shipAction(symbol) }) > 0
                      ? BUSY_REASON
                      : null;
            if (skip !== null || current === undefined) {
              failed.push({ symbol, message: skip ?? "Not in the fleet" });
              continue;
            }
            attempted += 1;
            await navigateShip(symbol, waypoint, current.nav.status === "DOCKED", token);
          } else if (job.kind === "pin" || job.kind === "unpin") {
            if (job.kind === "pin") {
              if (job.pinKind === undefined) {
                failed.push({ symbol, message: "No kind of work chosen" });
                continue;
              }
              attempted += 1;
              await automationService.pinShip(symbol, job.pinKind, token);
            } else {
              attempted += 1;
              await automationService.unpinShip(symbol, token);
            }
          } else {
            attempted += 1;
            await (job.kind === "take" ? automationService.takeManualControl(symbol, token) : automationService.returnToAutopilot(symbol, token));
          }
          done += 1;
        } catch (err) {
          failed.push({ symbol, message: messageOf(err, "Failed") });
        }
      }
      return { done, failed, attempted };
    },
    // Options-level: these run after the section unmounted too (mutate-level callbacks do not).
    onSuccess: (result, job) => {
      if (result.failed.length > 0) {
        // Sticky: a 6 s alert would lose the ship names.
        pushAlert(`${LABELS[job.kind]} failed: ${result.failed.map((f) => `${f.symbol} (${f.message})`).join("; ")}`, { sticky: true });
      }
      if (result.attempted > 0) refresh(job);
    },
    onError: (err, job) => {
      pushAlert(`${LABELS[job.kind]} failed: ${messageOf(err, "unknown error")}`, { sticky: true });
      refresh(job);
    },
  });

  // From the mutation cache, so a remounted section is still busy.
  const running = useMutationState({ filters: { mutationKey: queryKeys.fleetBatch(), status: "pending" } }).length > 0;

  /** Starts the batch unless one runs. The guard is imperative and synchronous: `disabled` lags a render behind a double click. */
  const run = (job: BatchJob) => {
    if (queryClient.isMutating({ mutationKey: queryKeys.fleetBatch() }) > 0) return;
    mutation.mutate(job);
  };

  return { run, running, result: mutation.data ?? null };
}
