import { describe, expect, it } from "vitest";
import type { AutopilotSnapshot } from "../../api/automationService";
import { ACTION_LABEL, autopilotView } from "./autopilotView";

const view = (status: AutopilotSnapshot["status"], mode: AutopilotSnapshot["mode"]) =>
  autopilotView({ status, mode });

describe("autopilotView", () => {
  it.each([
    ["disarmed", null, "grey", "Autopilot · off", "Disarmed", ["arm"]],
    ["armed", "shadow", "blue", "Autopilot · shadow", "Armed · shadow", ["goLive", "pause", "abort"]],
    ["armed", "live", "green", "Autopilot · armed", "Armed · live", ["toShadow", "pause", "abort"]],
    ["paused", "live", "yellow", "Autopilot · paused", "Paused", ["resume", "toShadow", "abort"]],
    ["paused", "shadow", "yellow", "Autopilot · paused", "Paused", ["resume", "abort"]],
    ["aborted", "live", "red", "Autopilot · aborted", "Aborted", ["arm"]],
    ["aborted", null, "red", "Autopilot · aborted", "Aborted", ["arm"]],
  ] as const)("%s + %s -> %s, %s, actions %j", (status, mode, tone, label, headline, actions) => {
    const v = view(status, mode);
    expect(v.tone).toBe(tone);
    expect(v.label).toBe(label);
    expect(v.headline).toBe(headline);
    expect(v.actions).toEqual(actions);
    expect(v.line).not.toBe("");
  });

  // Resume re-arms in the mode the status reports; with no mode there is nothing to resume into.
  it("a paused status with no mode offers Arm… instead of Resume", () => {
    expect(view("paused", null).actions).toEqual(["arm", "abort"]);
  });

  it("an unknown status (loading or failed) is grey, labelled with a dash, and offers no action", () => {
    const v = autopilotView(undefined);
    expect(v).toMatchObject({ tone: "grey", label: "Autopilot · –", actions: [] });
  });

  it("says what To shadow does where it is offered, and nothing elsewhere", () => {
    const note =
      "To shadow: no new orders. A ship that is under way still arrives, and its task is kept for the next Live unless you confirm a cycle for that ship.";
    expect(view("armed", "live").note).toBe(note);
    expect(view("paused", "live").note).toBe(note);
    for (const v of [view("disarmed", null), view("armed", "shadow"), view("paused", "shadow"), view("aborted", null)]) {
      expect(v.note).toBeUndefined();
    }
    expect(ACTION_LABEL.toShadow).toBe("To shadow");
  });

  it("says what the mock says, with the ellipsis character", () => {
    expect(view("disarmed", null).line).toBe("Ships do nothing on their own. Fly them by hand, or arm.");
    expect(view("armed", "shadow").line).toBe(
      "Plans on schedule, sends no orders. Decisions are logged so you can judge them first.",
    );
    expect(view("armed", "live").line).toBe("Orders go to the fleet.");
    expect(view("paused", "live").line).toBe("Ships finish the step they are on and start no new one.");
    expect(view("aborted", null).line).toBe("Everything stopped at once. Arm again to continue.");
    expect(ACTION_LABEL.arm).toBe("Arm…");
    expect(ACTION_LABEL.goLive).toBe("Go live…");
  });
});
