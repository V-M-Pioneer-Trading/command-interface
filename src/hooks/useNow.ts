import { useSyncExternalStore } from "react";

/** How often the shared clock moves. Fixed: it only has to be finer than the polls that make a deadline matter. */
export const NOW_TICK_MS = 30_000;

// One clock for every consumer, so the contracts section and the menu's count read the same `now` and cannot
// disagree for a tick. A read of `Date.now()` in render fails `react-hooks/purity`, and a refetch that answers with
// equal data does not re-render a component, so only a clock moves a contract past its deadline on an open page.
let now = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    // The cached value is as old as the last tick of the last consumer: refresh it before the first one reads again.
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((notify) => { notify(); });
    }, NOW_TICK_MS);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

const getSnapshot = () => now;

/** The current time in ms, refreshed every `NOW_TICK_MS` while anything is mounted that reads it. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
