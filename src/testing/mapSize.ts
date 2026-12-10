import { vi } from "vitest";

/**
 * jsdom has no `ResizeObserver` and measures every element as 0 x 0, so `useElementSize` never reports a size and a
 * map never mounts. Tests that render a map call this in `beforeEach` (and `uninstallMapSize` in `afterEach`):
 * every element then measures `width` x `height`, and the observer reports once on `observe`, like a real one.
 * There is no fallback size in production code; this stub is the only place a size is made up.
 */
export function installMapSize(width = 960, height = 600): void {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: () => void) {}
      observe() {
        this.callback();
      }
      unobserve = () => undefined;
      disconnect = () => undefined;
    },
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  });
}

export function uninstallMapSize(): void {
  vi.unstubAllGlobals();
}
