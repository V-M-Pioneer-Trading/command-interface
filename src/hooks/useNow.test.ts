import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { NOW_TICK_MS, useNow } from "./useNow";

const START = Date.parse("2026-12-10T12:00:00Z");

describe("useNow", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(START);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is the time at mount and moves once per tick", () => {
    const { result, unmount } = renderHook(() => useNow());
    expect(result.current).toBe(START);
    act(() => { vi.advanceTimersByTime(NOW_TICK_MS); });
    expect(result.current).toBe(START + NOW_TICK_MS);
    unmount();
  });

  it("shares one interval between consumers and clears it when the last one leaves", () => {
    const a = renderHook(() => useNow());
    const b = renderHook(() => useNow());
    expect(vi.getTimerCount()).toBe(1);
    a.unmount();
    expect(vi.getTimerCount()).toBe(1);
    b.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("two consumers read the same value on every tick", () => {
    const a = renderHook(() => useNow());
    const b = renderHook(() => useNow());
    act(() => { vi.advanceTimersByTime(NOW_TICK_MS * 2); });
    expect(a.result.current).toBe(b.result.current);
    expect(a.result.current).toBe(START + NOW_TICK_MS * 2);
    a.unmount();
    b.unmount();
  });

  it("a consumer that mounts after a quiet spell reads the current time, not the last tick", () => {
    renderHook(() => useNow()).unmount();
    vi.setSystemTime(START + 3 * 60 * 60 * 1000);
    const { result, unmount } = renderHook(() => useNow());
    expect(result.current).toBe(START + 3 * 60 * 60 * 1000);
    unmount();
  });
});
