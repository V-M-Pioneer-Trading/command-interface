import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useMapViewport } from "./useMapViewport";

const plain = ({ children }: { children: ReactNode }) => <>{children}</>;
const strict = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;

describe("useMapViewport re-clamp on resize", () => {
  it.each([
    ["plain", plain],
    ["StrictMode", strict],
  ])("clamps a corner-panned view in the same commit as the shrink (%s)", (_name, wrapper) => {
    const { result, rerender } = renderHook(
      (size: { width: number; height: number }) => useMapViewport(size),
      { initialProps: { width: 1000, height: 800 }, wrapper },
    );

    act(() => { result.current.zoomBy(4); });
    // Pan to the bottom-right corner: the most negative offsets allowed at 4x.
    act(() => { result.current.revealPoint(1000, 800, 0); });
    expect(result.current.view).toEqual({ scale: 4, tx: -3000, ty: -2400 });

    rerender({ width: 500, height: 400 });

    // The offsets must already be inside the new bounds (500 * (1 - 4), 400 * (1 - 4)),
    // with no committed render between the resize and the clamp.
    expect(result.current.view).toEqual({ scale: 4, tx: -1500, ty: -1200 });
  });
});

describe("useMapViewport zoom-out past the fit (opt-in)", () => {
  const size = { width: 1000, height: 800 };
  const wheel = (el: Element, deltaY: number, deltaX = 0) => {
    act(() => { el.dispatchEvent(new WheelEvent("wheel", { deltaY, deltaX, bubbles: true, cancelable: true })); });
  };
  function setup(onZoomOutPastFit: (() => void) | undefined, wrapper = plain) {
    const hook = renderHook((props: { cb: (() => void) | undefined }) => useMapViewport({ ...size, ...(props.cb && { onZoomOutPastFit: props.cb }) }), {
      initialProps: { cb: onZoomOutPastFit },
      wrapper,
    });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    act(() => { hook.result.current.svgRef(svg); });
    return { ...hook, svg };
  }
  const at = (ms: number) => vi.setSystemTime(ms);
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); at(10_000); });
  afterEach(() => { vi.useRealTimers(); });

  it("calls it once for a zoom-out wheel at the fit, and does not zoom", () => {
    const cb = vi.fn();
    const { svg, result } = setup(cb);
    wheel(svg, 100);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(result.current.view.scale).toBe(1);
  });

  it.each([["plain", plain], ["StrictMode", strict]])("calls it once, not twice, under %s", (_n, wrapper) => {
    const cb = vi.fn();
    const { svg } = setup(cb, wrapper);
    wheel(svg, 100);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("does not call it for a sideways swipe or a shift-scroll (deltaY 0), nor for a zoom-in", () => {
    const cb = vi.fn();
    const { svg, result } = setup(cb);
    wheel(svg, 0, 120);
    wheel(svg, 0, -120);
    at(20_000);
    wheel(svg, -100);
    expect(cb).not.toHaveBeenCalled();
    expect(result.current.view.scale).toBeGreaterThan(1);
  });

  it("does not call it while zoomed in, and a burst that reaches the fit does not carry on past it", () => {
    const cb = vi.fn();
    const { svg, result } = setup(cb);
    act(() => { result.current.zoomBy(2); });
    expect(result.current.view.scale).toBe(2);
    // A burst of zoom-out events, 20 ms apart, more than it takes to reach the fit.
    for (let i = 0; i < 8; i++) {
      at(10_000 + 20 * (i + 1));
      wheel(svg, 100);
    }
    expect(result.current.view.scale).toBe(1);
    expect(cb).not.toHaveBeenCalled();
    // The burst's tail is still part of that gesture; a new gesture after a pause leaves.
    at(10_000 + 20 * 9 + 400);
    wheel(svg, 100);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the opt-in", () => {
    const { svg, result } = setup(undefined);
    wheel(svg, 100);
    act(() => { result.current.zoomBy(1 / 1.3); });
    expect(result.current.view.scale).toBe(1);
  });

  it("calls the latest callback, not the one the listener was bound with", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { svg, rerender } = setup(first);
    rerender({ cb: second });
    wheel(svg, 100);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("also leaves for the zoom-out button's call and the minus key, once each after a pause", () => {
    const cb = vi.fn();
    const { result } = setup(cb);
    act(() => { result.current.zoomBy(1 / 1.3); });
    expect(cb).toHaveBeenCalledTimes(1);
    at(20_000);
    act(() => { result.current.bind.onKeyDown({ key: "-", preventDefault: () => undefined } as never); });
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
