import { describe, expect, it } from "vitest";
import { nextPick, sendShipTo, standingCourse, type Pick } from "./pick";

const at: Record<string, string> = { S1: "A1", S2: "B2" };
const waypointOf = (s: string) => at[s];
const ship = (symbol: string) => ({ kind: "ship", symbol }) as const;
const wp = (symbol: string) => ({ kind: "waypoint", symbol }) as const;

describe("nextPick", () => {
  it("picks a ship, and a waypoint when no ship is picked", () => {
    expect(nextPick(null, ship("S1"), waypointOf)).toEqual({ kind: "ship", symbol: "S1", course: null });
    expect(nextPick(null, wp("C3"), waypointOf)).toEqual({ kind: "waypoint", symbol: "C3" });
    expect(nextPick(wp("C3"), wp("D4"), waypointOf)).toEqual({ kind: "waypoint", symbol: "D4" });
  });

  it("clears everything on empty map", () => {
    expect(nextPick({ kind: "ship", symbol: "S1", course: { to: "C3", from: "A1" } }, null, waypointOf)).toBeNull();
    expect(nextPick(wp("C3") as Pick, null, waypointOf)).toBeNull();
  });

  it("sets a course when a waypoint is hit with a ship picked, and replaces it on the next waypoint", () => {
    const first = nextPick({ kind: "ship", symbol: "S1", course: null }, wp("C3"), waypointOf);
    expect(first).toEqual({ kind: "ship", symbol: "S1", course: { to: "C3", from: "A1" } });
    expect(nextPick(first, wp("D4"), waypointOf)).toEqual({ kind: "ship", symbol: "S1", course: { to: "D4", from: "A1" } });
  });

  it("makes the ship's own waypoint a course too (the panel says 'Already here')", () => {
    expect(nextPick({ kind: "ship", symbol: "S1", course: null }, wp("A1"), waypointOf)).toEqual({
      kind: "ship",
      symbol: "S1",
      course: { to: "A1", from: "A1" },
    });
  });

  it("switches to another ship without its course, and keeps the course when the picked ship is hit again", () => {
    const picked: Pick = { kind: "ship", symbol: "S1", course: { to: "C3", from: "A1" } };
    expect(nextPick(picked, ship("S2"), waypointOf)).toEqual({ kind: "ship", symbol: "S2", course: null });
    expect(nextPick(picked, ship("S1"), waypointOf)).toBe(picked);
  });

  it("gives a ship it cannot place no course", () => {
    expect(nextPick({ kind: "ship", symbol: "GONE", course: null }, wp("C3"), waypointOf)).toEqual({ kind: "ship", symbol: "GONE", course: null });
  });
});

describe("sendShipTo", () => {
  it("is the state of picking the ship and then clicking the waypoint, from any pick", () => {
    const expected = { kind: "ship", symbol: "S2", course: { to: "C3", from: "B2" } };
    expect(sendShipTo(wp("C3") as Pick, "S2", "C3", waypointOf)).toEqual(expected);
    expect(sendShipTo(null, "S2", "C3", waypointOf)).toEqual(expected);
    expect(sendShipTo({ kind: "ship", symbol: "S1", course: null }, "S2", "C3", waypointOf)).toEqual(expected);
  });
});

describe("standingCourse", () => {
  const picked: Pick = { kind: "ship", symbol: "S1", course: { to: "C3", from: "A1" } };
  const nav = (status: string, waypointSymbol: string) => ({ nav: { status, waypointSymbol } });

  it("stands while the ship is where it was, docked or in orbit", () => {
    expect(standingCourse(picked, nav("IN_ORBIT", "A1"))).toEqual({ to: "C3", from: "A1" });
    expect(standingCourse(picked, nav("DOCKED", "A1"))).toEqual({ to: "C3", from: "A1" });
  });

  it("ends once the ship is under way, or somewhere else, or gone", () => {
    expect(standingCourse(picked, nav("IN_TRANSIT", "C3"))).toBeNull();
    expect(standingCourse(picked, nav("IN_TRANSIT", "A1"))).toBeNull();
    expect(standingCourse(picked, nav("IN_ORBIT", "C3"))).toBeNull();
    expect(standingCourse(picked, undefined)).toBeNull();
  });

  it("is null without a course or a ship pick", () => {
    expect(standingCourse({ kind: "ship", symbol: "S1", course: null }, nav("IN_ORBIT", "A1"))).toBeNull();
    expect(standingCourse(wp("C3") as Pick, nav("IN_ORBIT", "A1"))).toBeNull();
    expect(standingCourse(null, nav("IN_ORBIT", "A1"))).toBeNull();
  });
});
