import { describe, expect, it } from "vitest";
import type { Anomaly } from "../../api/automationService";
import { groupProblems, splitProblems } from "./openProblems";

let n = 0;
// The spec types `type` as the eight emitted names; these tests also feed names it does not list, which the UI handles on purpose.
const row = (dedupeKey: string, over: Partial<Omit<Anomaly, "type">> & { type?: string } = {}): Anomaly => ({
  id: String(++n),
  type: "earnings_stalled",
  dedupeKey,
  detectedAt: "2026-12-10T10:00:00Z",
  detail: {},
  deliveredAt: null,
  deliveryAttempts: 0,
  ...over,
} as Anomaly);

describe("groupProblems", () => {
  it("groups one problem per dedupeKey and counts how often each fired, all of them open without a mark", () => {
    const rows = [row("a"), row("a"), row("a"), row("a"), row("b")];
    const problems = groupProblems(rows);
    expect(problems.map((p) => [p.dedupeKey, p.fired])).toEqual([["a", 4], ["b", 1]]);
    expect(splitProblems(rows).open).toHaveLength(problems.length);
  });

  it("takes type, detail and delivery state from the newest row of a group, not the first listed", () => {
    const problems = groupProblems([
      row("a", { type: "old", detectedAt: "2026-12-10T09:00:00Z", deliveredAt: "2026-12-10T09:01:00Z" }),
      row("a", { type: "new", detectedAt: "2026-12-10T11:00:00Z", detail: { ship: "S-1" }, deliveryAttempts: 3 }),
      row("a", { type: "mid", detectedAt: "2026-12-10T10:00:00Z", deliveredAt: "2026-12-10T10:01:00Z" }),
    ]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ type: "new", detail: { ship: "S-1" }, deliveredAt: null, deliveryAttempts: 3, fired: 3 });
  });

  it("takes firstDetectedAt from the oldest row of a group, wherever it is listed, and the group's own newest for detectedAt", () => {
    const problems = groupProblems([
      row("a", { detectedAt: "2026-12-10T10:00:00Z" }),
      row("a", { detectedAt: "2026-12-10T08:00:00Z" }),
      row("a", { detectedAt: "2026-12-10T11:00:00Z" }),
      row("b", { detectedAt: "2026-12-10T09:30:00Z" }),
    ]);
    expect(problems.map((p) => [p.dedupeKey, p.firstDetectedAt, p.detectedAt])).toEqual([
      ["a", "2026-12-10T08:00:00Z", "2026-12-10T11:00:00Z"],
      ["b", "2026-12-10T09:30:00Z", "2026-12-10T09:30:00Z"],
    ]);
  });

  it("lists the problem with the newest row first", () => {
    const problems = groupProblems([
      row("old", { detectedAt: "2026-12-10T08:00:00Z" }),
      row("new", { detectedAt: "2026-12-10T12:00:00Z" }),
    ]);
    expect(problems.map((p) => p.dedupeKey)).toEqual(["new", "old"]);
  });

  it("is empty for no anomalies", () => {
    expect(groupProblems([])).toEqual([]);
  });
});

describe("splitProblems", () => {
  const mark = { actor: "user_1", at: "2026-12-10T10:05:00Z" };

  it("keeps an acknowledged problem out of the open ones; the newest row decides, so one that came back is open", () => {
    const { open, acknowledged } = splitProblems([
      row("seen", { acknowledgement: mark }),
      row("back", { detectedAt: "2026-12-10T09:00:00Z", acknowledgement: mark }),
      row("back", { detectedAt: "2026-12-10T11:00:00Z", acknowledgement: null }),
      row("new"),
    ]);
    expect(open.map((p) => p.dedupeKey)).toEqual(["back", "new"]);
    expect(acknowledged.map((p) => [p.dedupeKey, p.acknowledgement])).toEqual([["seen", mark]]);
  });
});
