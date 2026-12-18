import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { holdPress, NEGOTIATE_HOLD, readSucceeded, resetPressGuard, settlePress, startRead, usePressGuard } from "./pressGuard";

afterEach(resetPressGuard);

describe("negotiate hold (meta#343)", () => {
  it("is released only by a contracts read that STARTED after the press settled, never by the decisions read; the accept hold the other way round", () => {
    const { result } = renderHook(() => usePressGuard());
    const early = startRead();
    act(() => { holdPress(NEGOTIATE_HOLD); holdPress("contract-1"); settlePress(NEGOTIATE_HOLD); settlePress("contract-1"); });
    act(() => { readSucceeded(early, true); readSucceeded(early, false); });
    expect([...result.current].sort()).toEqual(["contract-1", NEGOTIATE_HOLD]);
    const late = startRead();
    act(() => { readSucceeded(late, false); });
    expect([...result.current]).toEqual([NEGOTIATE_HOLD]);
    act(() => { readSucceeded(late, true); });
    expect(result.current.size).toBe(0);
  });
});
