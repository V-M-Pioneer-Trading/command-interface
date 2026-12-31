import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "../../hooks/queryKeys";
import { agentService, type FleetEarnings } from "../../api/agentService";
import { automationService, type Anomaly, type AutopilotSnapshot } from "../../api/automationService";
import { fleetEarnings } from "../../testing/earnings";
import { formatTime } from "./timeLabels";
import { averageWords, useAutopilotFacts, useAutopilotView } from "./useAutopilotFacts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const anomaly = (dedupeKey: string): Anomaly =>
  ({ id: dedupeKey, type: "x" as Anomaly["type"], dedupeKey, detectedAt: "2026-12-10T10:00:00Z", detail: {}, deliveredAt: null, deliveryAttempts: 0, acknowledgement: null });
const digest = (...keys: string[]) => ({ anomalies: keys.map(anomaly), events: [] }) as never;
const answers = (data: FleetEarnings) => vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(data);
const SINCE = `counting since ${formatTime("2026-12-29T09:05:00Z")}`;

function setup<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(hook, { wrapper }) };
}

// Where the two reads stand, so a test waits for them to settle instead of sleeping.
const statuses = (client: QueryClient) => [
  client.getQueryState(queryKeys.earnings())?.status,
  client.getQueryState(queryKeys.anomaliesDigest())?.status,
];

const NONE = { creditsPerHour: "—", windowAverage: "—", coveredHours: 0, note: null, openProblems: "—", acknowledgedProblems: 0 };

async function facts(data: FleetEarnings) {
  answers(data);
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digest());
  const rendered = setup(useAutopilotFacts);
  await waitFor(() => { expect(statuses(rendered.client)).toEqual(["success", "success"]); });
  return rendered.result.current;
}

describe("useAutopilotFacts", () => {
  it("shows the newest hour's net, the mean of the covered hours, and the distinct open problems", async () => {
    answers(fleetEarnings([[true, 1234], [true, 100], [false, 5000], [true, 100]]));
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digest("a", "a", "b"));
    const { result, client } = setup(useAutopilotFacts);
    await waitFor(() => { expect(result.current.openProblems).toBe("2"); });
    await waitFor(() => { expect(result.current.coveredHours).toBe(3); });
    expect(result.current.creditsPerHour).toBe(`${(1234).toLocaleString()} cr/h`);
    expect(result.current.windowAverage).toBe(`${(478).toLocaleString()} cr/h`);
    expect(averageWords(result.current)).toBe(`Average over 3 h: ${(478).toLocaleString()} cr/h`);
    expect(result.current.note).toBe(SINCE);
    // One entry per read: every screen calls the hook with no params.
    expect(client.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([["earnings"], ["anomaliesDigest"]]);
  });

  it("is a dash while both reads are pending, never 0", () => {
    vi.spyOn(agentService, "getFleetEarnings").mockReturnValue(new Promise(() => undefined));
    vi.spyOn(automationService, "getAnomaliesDigest").mockReturnValue(new Promise(() => undefined));
    const { result } = setup(useAutopilotFacts);
    expect(result.current).toEqual(NONE);
    expect(averageWords(result.current)).toBe("Average —");
  });

  it("is a dash for a read that failed", async () => {
    vi.spyOn(agentService, "getFleetEarnings").mockRejectedValue(new Error("down"));
    vi.spyOn(automationService, "getAnomaliesDigest").mockRejectedValue(new Error("down"));
    const { result, client } = setup(useAutopilotFacts);
    await waitFor(() => { expect(statuses(client)).toEqual(["error", "error"]); });
    expect(result.current).toEqual(NONE);
  });

  it("shows 0 for a covered hour with nothing earned, with no note", async () => {
    const got = await facts(fleetEarnings([[true, 0]]));
    expect(got.creditsPerHour).toBe("0 cr/h");
    expect(got.windowAverage).toBe("0 cr/h");
    expect(got.note).toBeNull();
    expect(got.openProblems).toBe("0");
  });

  it("shows money of an uncovered hour, with the note and no average", async () => {
    const got = await facts(fleetEarnings([[false, 700]]));
    expect(got.creditsPerHour).toBe("700 cr/h");
    expect(got.windowAverage).toBe("—");
    expect(got.note).toBe(SINCE);
  });

  it("is a dash, with the note, for an uncovered hour with nothing in it", async () => {
    const got = await facts(fleetEarnings([[false, 0]]));
    expect(got.creditsPerHour).toBe("—");
    expect(got.note).toBe(SINCE);
  });

  it("says nothing is counted yet without a ledger", async () => {
    const got = await facts(fleetEarnings([[false, null]], {}, null));
    expect(got.creditsPerHour).toBe("—");
    expect(got.note).toBe("nothing counted yet");
  });

  it("goes to a dash when a refetch fails after an answer, not the old number", async () => {
    const e = answers(fleetEarnings([[true, 500]]));
    const d = vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digest("a"));
    const { result, client } = setup(useAutopilotFacts);
    await waitFor(() => { expect(result.current.openProblems).toBe("1"); });
    await waitFor(() => { expect(result.current.creditsPerHour).toBe("500 cr/h"); });

    e.mockRejectedValue(new Error("down"));
    d.mockRejectedValue(new Error("down"));
    await client.refetchQueries();
    await waitFor(() => { expect(result.current).toEqual(NONE); });
    // The failed read still holds the old data: the rule is the read's status, not whether data exists.
    expect(client.getQueryData(queryKeys.earnings())).toBeTruthy();
  });
});

describe("useAutopilotView", () => {
  const snap = (status: AutopilotSnapshot["status"], mode: AutopilotSnapshot["mode"]) => ({ status, mode }) as AutopilotSnapshot;

  it("words the status read: unknown until it arrives, then its state", async () => {
    vi.spyOn(automationService, "getStatus").mockResolvedValue(snap("armed", "shadow"));
    const { result } = setup(useAutopilotView);
    expect(result.current.headline).toBe("Autopilot status unknown");
    await waitFor(() => { expect(result.current.headline).toBe("Armed · shadow"); });
  });

  it("keeps the last known state through a failed refetch, so Pause and Abort stay", async () => {
    const getStatus = vi.spyOn(automationService, "getStatus").mockResolvedValue(snap("armed", "live"));
    const { result, client } = setup(useAutopilotView);
    await waitFor(() => { expect(result.current.headline).toBe("Armed · live"); });
    getStatus.mockRejectedValue(new Error("down"));
    await client.refetchQueries();
    expect(result.current.headline).toBe("Armed · live");
    expect(result.current.actions).toEqual(["toShadow", "pause", "abort"]);
  });
});
