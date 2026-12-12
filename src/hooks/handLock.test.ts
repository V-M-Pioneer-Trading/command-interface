import { describe, expect, it } from "vitest";
import type { AutopilotSnapshot, ShipTask } from "../api/automationService";
import { handLocked } from "./handLock";

const snap = (status: AutopilotSnapshot["status"], mode: AutopilotSnapshot["mode"]): AutopilotSnapshot => ({ status, mode });
const task = (manual: boolean): ShipTask => ({ shipSymbol: "S-1", manual }) as ShipTask;

describe("handLocked", () => {
  it.each([
    ["armed", "live", true],
    ["paused", "live", true],
    ["armed", "shadow", false],
    ["paused", "shadow", false],
    ["disarmed", "live", false],
    ["aborted", "live", false],
    ["disarmed", null, false],
  ] as const)("a non-manual ship under %s / %s: locked %s", (status, mode, locked) => {
    expect(handLocked(snap(status, mode), task(false))).toBe(locked);
  });

  it("a manual ship is never locked", () => {
    expect(handLocked(snap("armed", "live"), task(true))).toBe(false);
  });

  it("a ship with no row counts as not manual: locked", () => {
    expect(handLocked(snap("armed", "live"), null)).toBe(true);
  });

  it("an unanswered snapshot or task read is not a lock", () => {
    expect(handLocked(undefined, task(false))).toBe(false);
    expect(handLocked(snap("armed", "live"), undefined)).toBe(false);
    expect(handLocked(undefined, undefined)).toBe(false);
  });
});
