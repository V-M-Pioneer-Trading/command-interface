import { useSyncExternalStore } from "react";
import { agentService } from "../api/agentService";
import { usePurchaseHoldCopyQuery } from "./queries";

/**
 * Buy stays shut after a ship purchase that got no clear answer (meta#238). A 5xx, a timeout or a thrown fetch error
 * may hide a purchase that is still queued upstream and lands after our credits re-read, so the balance on screen is
 * stale and a second Buy could overspend. Only a 4xx proves the game never ran the request.
 *
 * The hold lives here, a module value, not state and not the query cache (gc after 5 min): every yard shares it and it
 * survives a remount. The failure time is mirrored to sessionStorage so a reload of the same tab keeps it (a second
 * tab or a new session does not; out of scope). Tests reset it.
 *
 * Release: after MARGIN the stored copy's status is read (our store, never the game) every 20 s. The first answer
 * sets a baseline `lastReconciledAt`; a later, different one means a reconcile settled after the margin, so the
 * purchase has landed in our store. Agent, ships and yard are read again and only then is the hold dropped, so no Buy
 * is offered on an agent read from before that reconcile. The browser clock only measures elapsed time here: a server
 * timestamp is never compared with it.
 *
 * A supply to a construction site that got no clear answer holds the same way (meta#521): the goods may be gone from the
 * hold, and only a reconcile after the margin says so. `createHold` is the one rule; each kind has its own hold.
 */

/** The ADR margin (meta docs/adr/0007): a reconcile settled this long after the failure has seen the purchase. Fixed, no knob. */
export const HOLD_MARGIN_MS = 135_000;

function createHold(storageKey: string, kind: "purchase" | "supply") {
  let failedAt: number | null = null;
  let hydrated = false;
  /** `undefined` until the first successful read after the margin; then that read's `lastReconciledAt`. Not persisted. */
  let baseline: string | null | undefined;
  /** What the caller noted at the last failure; kept past the release, gone with the page. */
  let noted: string | undefined;
  const listeners = new Set<() => void>();

  const store = (): Storage | null => {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  };

  function snapshot(): number | null {
    if (!hydrated) {
      hydrated = true;
      const raw = store()?.getItem(storageKey);
      const n = raw === null || raw === undefined ? NaN : Number(raw);
      failedAt = Number.isFinite(n) ? n : null;
    }
    return failedAt;
  }

  function set(next: number | null) {
    hydrated = true;
    failedAt = next;
    baseline = undefined;
    try {
      if (next === null) store()?.removeItem(storageKey);
      else store()?.setItem(storageKey, String(next));
    } catch {
      // shortcut: a full or blocked sessionStorage only loses the reload survival, upgrade if that ever matters.
    }
    listeners.forEach((l) => { l(); });
  }

  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  };

  const useHeld = (): number | null => useSyncExternalStore(subscribe, snapshot);

  /**
   * Releases the hold (see the module doc). Mount where the hold is shown. The read runs only while held; its function
   * sends nothing before failure + margin, so there is no clock gate to tick. The key sits under `copyStatus()`, so the
   * services menu's Reconcile press refetches it, and carries the failure time, so a copy status cached before the hold
   * is never used.
   */
  function useRelease(heldAt: number | null, reread: () => Promise<unknown>): void {
    usePurchaseHoldCopyQuery(kind, heldAt, async ({ signal }) => {
      if (heldAt === null || Date.now() < heldAt + HOLD_MARGIN_MS) return null;
      const status = await agentService.getCopyStatus();
      if (signal.aborted || failedAt !== heldAt) return status;
      const at = status.lastReconciledAt ?? null;
      if (at === null) return status;
      if (baseline === undefined) {
        baseline = at;
      } else if (at !== baseline) {
        await reread();
        if (failedAt === heldAt) set(null);
      }
      return status;
    });
  }

  return {
    /** A press ended with no clear answer: hold from now. */
    hold: (note?: string) => { noted = note; set(Date.now()); },
    note: () => noted,
    useHeld,
    useRelease,
    /** Only for tests: the hold is a module value (and sessionStorage, which a reload test seeds). */
    reset: () => {
      hydrated = false;
      failedAt = null;
      baseline = undefined;
      noted = undefined;
      try {
        store()?.removeItem(storageKey);
      } catch {
        // nothing to clear
      }
      listeners.forEach((l) => { l(); });
    },
  };
}

const purchase = createHold("purchaseHoldFailedAt", "purchase");
/** A purchase ended with no clear answer: hold Buy from now. */
export const holdPurchase = () => { purchase.hold(); };
/** The time the last unanswered purchase failed, `null` when Buy is not held. */
export const usePurchaseHold = purchase.useHeld;
export const usePurchaseHoldRelease = purchase.useRelease;
/** Only for tests. */
export const resetPurchaseHold = purchase.reset;

/** The same for a construction supply (one hold for every ship: the site's numbers are in doubt too). */
const supply = createHold("supplyHoldFailedAt", "supply");
export const holdSupply = supply.hold;
export const useSupplyHold = supply.useHeld;
export const useSupplyHoldRelease = supply.useRelease;
/** The site the last unclear supply was made on (`<waypoint> <readAt>`): while it is still the one stored, it is out of doubt only after a new read. */
export const supplyNote = supply.note;
export const resetSupplyHold = supply.reset;
