import { describe, expect, it } from "vitest";
import type { NextContract } from "../../api/automationService";
import { ApiError } from "../../api/client";
import { formatWhen } from "./contractView";
import { askErrorWords, isAnswered, nextContractLine } from "./nextContractWords";

const UNTIL = "2099-01-01T00:00:00Z";
const next = (over: Record<string, unknown>) =>
  ({ state: "off", reason: null, until: null, shipSymbol: null, waypoint: null, stamp: "3", pressable: false, ...over }) as NextContract;
const text = (over: Record<string, unknown>) => nextContractLine(next(over))?.text;

describe("nextContractLine (meta#512): every state and reason the service sends", () => {
  it.each([
    [{ state: "off", reason: "contracts-off" }, "Contract work is off (contract.taskWeight is 0)."],
    [{ state: "off", reason: "disarmed" }, "Contract work is off: the autopilot is switched off."],
    [{ state: "off", reason: "paused" }, "Contract work is off: the autopilot is paused."],
    [{ state: "off", reason: "aborted" }, "Contract work is off: the autopilot was aborted."],
    [{ state: "running", until: UNTIL }, `A contract is running until ${formatWhen(UNTIL)}.`],
    [{ state: "running" }, "A contract is running."],
    [{ state: "offered", until: UNTIL }, `An offer is open until ${formatWhen(UNTIL)}.`],
    [{ state: "offered" }, "An offer is open."],
    [{ state: "asking", shipSymbol: "S-1", pressable: true }, "The autopilot would ask for a contract now, with S-1."],
    [{ state: "asking", shipSymbol: "S-1" }, "The autopilot is asking for a contract, with S-1."],
    [{ state: "asking" }, "The autopilot is asking for a contract."],
    [{ state: "waiting-for-ship", reason: "on-the-way", shipSymbol: "S-1", waypoint: "X1-A-B2" }, "Waiting: no ship at a place with a faction. S-1 is on the way to X1-A-B2."],
    [{ state: "waiting-for-ship", reason: "after-its-stop", shipSymbol: "S-1", waypoint: "X1-A-B2" }, "Waiting: no ship at a place with a faction. S-1 goes to X1-A-B2 after its current stop."],
    [{ state: "waiting-for-ship", reason: "needs-detour", shipSymbol: "S-1", waypoint: "X1-A-B2" }, "Waiting: no ship at a place with a faction. S-1 would have to fly to X1-A-B2; in Shadow the autopilot does not send it."],
    [{ state: "waiting-for-ship", reason: "no-free-ship" }, "Waiting: no ship at a place with a faction. No ship can be sent to one."],
    [{ state: "waiting-for-ship", reason: "no-faction-waypoint" }, "Waiting: no place with a faction is known in the fleet's systems."],
    [{ state: "waiting-after-request", reason: "refused", until: UNTIL }, `The game refused the last request. The next contract can be requested after ${formatWhen(UNTIL)}.`],
    [{ state: "waiting-after-request", reason: "outcome-unknown", until: UNTIL }, `The last request got no clear answer. Waiting until ${formatWhen(UNTIL)} and for the next copy check.`],
    [{ state: "waiting-after-request", reason: "outcome-unknown" }, "The last request got no clear answer. Waiting for the next copy check."],
    [{ state: "waiting-after-request", reason: "offer-not-stored", until: UNTIL }, `The game made an offer that is not stored yet. Waiting until ${formatWhen(UNTIL)} and for the next copy check.`],
    [{ state: "waiting-after-request", reason: "offer-not-stored" }, "The game made an offer that is not stored yet. Waiting for the next copy check."],
    [{ state: "unknown", reason: "stores-unreadable" }, "The autopilot cannot tell right now: its stored data cannot be read."],
  ])("%j", (over, words) => {
    expect(text(over)).toBe(words);
  });

  it("only contracts-off links to the knob", () => {
    expect(nextContractLine(next({ state: "off", reason: "contracts-off" }))?.knobs).toBe(true);
    expect(nextContractLine(next({ state: "off", reason: "paused" }))?.knobs).toBeUndefined();
  });

  it("Assign only for asking with pressable true and a ship, with the read's ship and stamp", () => {
    expect(nextContractLine(next({ state: "asking", shipSymbol: "S-1", pressable: true }))?.assign).toEqual({ shipSymbol: "S-1", stamp: "3" });
    expect(nextContractLine(next({ state: "asking", shipSymbol: "S-1" }))?.assign).toBeUndefined();
    expect(nextContractLine(next({ state: "asking", pressable: true }))?.assign).toBeUndefined();
    expect(nextContractLine(next({ state: "off", reason: "paused", shipSymbol: "S-1", pressable: true }))?.assign).toBeUndefined();
  });

  it.each([
    { state: "new-state" },
    { state: "off", reason: "new-reason" },
    { state: "off" },
    { state: "waiting-for-ship", reason: "constructor" },
    { state: "waiting-after-request", reason: "new-reason" },
    { state: "unknown", reason: "new-reason" },
    { state: "toString" },
  ])("an answer this build does not know shows nothing: %j", (over) => {
    expect(nextContractLine(next(over))).toBeUndefined();
    expect(isAnswered(next(over))).toBe(false);
  });

  it("no nextContract, no line", () => {
    expect(nextContractLine(undefined)).toBeUndefined();
    expect(nextContractLine(null as unknown as NextContract)).toBeUndefined();
    expect(isAnswered(undefined)).toBe(false);
  });
});

describe("askErrorWords", () => {
  it.each([
    [409, "disarmed", "Nothing was sent: the autopilot is switched off."],
    [409, "paused", "Nothing was sent: the autopilot is paused."],
    [409, "live", "Nothing was sent: the autopilot is Live and asks by itself."],
    [409, "already-sent", "Nothing was sent: this press was already used. The contracts were read again."],
    [409, "changed", "Nothing was sent: things changed since this was read. The contracts were read again."],
    [409, "refused", "The game refused the request. The contracts were read again."],
    [502, "outcome-unknown", "The game may or may not have made an offer; check Offered before pressing again."],
    [502, "a store the press reads did not answer", "Nothing was sent: the stored data did not answer."],
    [503, "the stored copy does not exist yet; try again shortly", "Nothing was sent: the stored copy is not filled yet."],
  ])("%d %s", (status, message, words) => {
    expect(askErrorWords(new ApiError(status, message))).toBe(words);
  });

  const UNCLEAR = "The game may or may not have made an offer; check Offered before pressing again.";
  it.each([
    [503, "the authentication service could not process this request", "Nothing was sent: the authentication service could not process this request."],
    [503, "Service Unavailable", UNCLEAR],
    [502, "", UNCLEAR],
    [502, "<html><body>Bad Gateway</body></html>", UNCLEAR],
    [504, "Gateway Timeout", UNCLEAR],
  ])("%d %j never names a cause or a certainty it cannot know", (status, message, words) => {
    expect(askErrorWords(new ApiError(status, message))).toBe(words);
  });

  it("an unlisted error is shown as it came", () => {
    expect(askErrorWords(new Error("boom"))).toBe("boom");
    expect(askErrorWords(new Error(""))).toBe("Failed to ask for a contract");
  });
});
