import { describe, expect, it } from "vitest";
import { formatTime } from "../components/autopilot/timeLabels";
import { countingSince, knownMoney } from "./earnings";

describe("knownMoney", () => {
  it.each([
    [undefined, true, null],
    [undefined, false, null],
    [0, true, 0],
    [0, false, null],
    [5, false, 5],
    [-5, false, -5],
    [-5, true, -5],
  ])("value %s, covered %s → %s", (value, covered, expected) => {
    expect(knownMoney(value, covered)).toBe(expected);
  });
});

describe("countingSince", () => {
  it("names the time the ledger counts since", () => {
    expect(countingSince("2026-12-29T09:05:00Z")).toBe(`counting since ${formatTime("2026-12-29T09:05:00Z")}`);
  });

  it("says nothing is counted yet without a ledger", () => {
    expect(countingSince(null)).toBe("nothing counted yet");
  });
});
