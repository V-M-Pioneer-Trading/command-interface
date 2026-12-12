import { vi } from "vitest";

let current = { width: 960, height: 600 };
const observers = new Set<() => void>();

const rect = () => ({
  x: 0,
  y: 0,
  left: 0,
  top: 0,
  right: current.width,
  bottom: current.height,
  width: current.width,
  height: current.height,
  toJSON: () => ({}),
});

/**
 * jsdom has no `ResizeObserver` and measures every element as 0 x 0, so `useElementSize` never reports a size and a
 * map never mounts. Tests that render a map call this in `beforeEach` (and `uninstallMapSize` in `afterEach`):
 * every element then measures `width` x `height`, and the observer reports once on `observe`, like a real one.
 * `resizeMap` changes that size later and calls every observer again. There is no fallback size in production code;
 * this stub is the only place a size is made up.
 */
export function installMapSize(width = 960, height = 600): void {
  current = { width, height };
  observers.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe() {
        observers.add(this.callback);
        this.callback();
      }
      unobserve = () => undefined;
      disconnect = () => { observers.delete(this.callback); };
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(rect);
}

/** Every element measures `width` x `height` from now on, and every observer is told (wrap the call in `act`). */
export function resizeMap(width: number, height: number): void {
  current = { width, height };
  observers.forEach((callback) => { callback(); });
}

export function uninstallMapSize(): void {
  observers.clear();
  vi.unstubAllGlobals();
}
