import type { AutopilotSnapshot } from "../../api/automationService";

export type AutopilotTone = "grey" | "blue" | "green" | "yellow" | "red";
export type AutopilotAction = "arm" | "goLive" | "toShadow" | "pause" | "resume" | "abort";

export const ACTION_LABEL: Record<AutopilotAction, string> = {
  arm: "Arm…",
  goLive: "Go live…",
  toShadow: "To shadow",
  pause: "Pause",
  resume: "Resume",
  abort: "Abort",
};

export interface AutopilotView {
  tone: AutopilotTone;
  /** The button's text: the state is the label. */
  label: string;
  /** The menu's state in words, and the one line under it. */
  headline: string;
  line: string;
  /** The actions that apply, in menu order. Gating (scope, busy) is the caller's. */
  actions: AutopilotAction[];
  /** What one of the actions does, where its label does not say it. */
  note?: string;
}

/** What To shadow does, true for a confirmed cycle too (meta#484): a press may finish or replace the kept task. */
const TO_SHADOW_NOTE =
  "To shadow: no new orders. A ship that is under way still arrives, and its task is kept for the next Live unless you confirm a cycle for that ship.";

/**
 * What the autopilot button shows for a status snapshot (redesign spec, "Autopilot button"). `undefined` is a
 * status that has not arrived (loading) or failed: grey, and nothing to click until it does.
 */
export function autopilotView(snapshot: AutopilotSnapshot | undefined): AutopilotView {
  if (!snapshot) {
    return {
      tone: "grey",
      label: "Autopilot · –",
      headline: "Autopilot status unknown",
      line: "No answer from automation-service yet.",
      actions: [],
    };
  }
  switch (snapshot.status) {
    case "disarmed":
      return {
        tone: "grey",
        label: "Autopilot · off",
        headline: "Disarmed",
        line: "Ships do nothing on their own. Fly them by hand, or arm.",
        actions: ["arm"],
      };
    case "armed":
      if (snapshot.mode === "shadow") {
        return {
          tone: "blue",
          label: "Autopilot · shadow",
          headline: "Armed · shadow",
          line: "Plans on schedule, sends no orders. Decisions are logged so you can judge them first.",
          actions: ["goLive", "pause", "abort"],
        };
      }
      return {
        tone: "green",
        label: "Autopilot · armed",
        headline: "Armed · live",
        line: "Orders go to the fleet.",
        actions: ["toShadow", "pause", "abort"],
        note: TO_SHADOW_NOTE,
      };
    case "paused": {
      const live = snapshot.mode === "live";
      return {
        tone: "yellow",
        label: "Autopilot · paused",
        headline: "Paused",
        line: "Ships finish the step they are on and start no new one.",
        // Resume re-arms in the mode the status reports; with no mode there is nothing to resume into.
        actions: live ? ["resume", "toShadow", "abort"] : snapshot.mode ? ["resume", "abort"] : ["arm", "abort"],
        ...(live && { note: TO_SHADOW_NOTE }),
      };
    }
    case "aborted":
      return {
        tone: "red",
        label: "Autopilot · aborted",
        headline: "Aborted",
        line: "Everything stopped at once. Arm again to continue.",
        actions: ["arm"],
      };
  }
}
