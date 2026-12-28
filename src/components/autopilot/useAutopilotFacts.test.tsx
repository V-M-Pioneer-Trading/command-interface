import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "../../hooks/queryKeys";
import { automationService, type Anomaly, type AutopilotSnapshot } from "../../api/automationService";
import { useAutopilotFacts, useAutopilotView } from "./useAutopilotFacts";

afterEach(cleanup);

const anomaly = (dedupeKey: string): Anomaly =>
  ({ id: dedupeKey, type: "x" as Anomaly["type"], dedupeKey, detectedAt: "2026-12-10T10:00:00Z", detail: {}, deliveredAt: null, deliveryAttempts: 0 });
const metrics = (...creditsPerHour: number[]) =>
  ({ rollups: creditsPerHour.map((c) => ({ creditsPerHour: c })), events: [] }) as never;
const digest = (...keys: string[]) => ({ anomalies: keys.map(anomaly), events: [] }) as never;

function setup<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(hook, { wrapper }) };
}

// Where the two reads stand, so a test waits for them to settle instead of sleeping.
const statuses = (client: QueryClient) => [
  client.getQueryState(queryKeys.metricsContext())?.status,
  client.getQueryState(queryKeys.anomaliesDigest())?.status,
];

const NONE = { creditsPerHour: "—", windowAverage: "—", rollupCount: null, openProblems: "—" };

describe("useAutopilotFacts", () => {
  it("shows the newest rollup, the mean of that read's rollups with their count, and the distinct open problems", async () => {
    vi.spyOn(automationService, "getMetricsContext").mockResolvedValue(metrics(1234.4, 100, 100));
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digest("a", "a", "b"));
    const { result, client } = setup(useAutopilotFacts);
    await waitFor(() => { expect(result.current.openProblems).toBe("2"); });
    expect(result.current).toEqual({
      creditsPerHour: `${(1234).toLocaleString()} cr/h`,
      windowAverage: `${(478).toLocaleString()} cr/h`,
      rollupCount: 3,
      openProblems: "2",
    });
    // Same reads as the autopilot button's menu: no params, so the keys are the bare ones.
    expect(client.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([["metricsContext"], ["anomaliesDigest"]]);
  });

  it("is a dash while both reads are pending, never 0", () => {
    vi.spyOn(automationService, "getMetricsContext").mockReturnValue(new Promise(() => undefined));
    vi.spyOn(automationService, "getAnomaliesDigest").mockReturnValue(new Promise(() => undefined));
    expect(setup(useAutopilotFacts).result.current).toEqual(NONE);
  });

  it("is a dash for a read that failed", async () => {
    vi.spyOn(automationService, "getMetricsContext").mockRejectedValue(new Error("down"));
    vi.spyOn(automationService, "getAnomaliesDigest").mockRejectedValue(new Error("down"));
    const { result, client } = setup(useAutopilotFacts);
    await waitFor(() => { expect(statuses(client)).toEqual(["error", "error"]); });
    expect(result.current).toEqual(NONE);
  });

  it("is a dash for a null answer (the scheduler is off)", async () => {
    vi.spyOn(automationService, "getMetricsContext").mockResolvedValue(null);
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
    const { result, client } = setup(useAutopilotFacts);
    await waitFor(() => { expect(statuses(client)).toEqual(["success", "success"]); });
    expect(result.current).toEqual(NONE);
  });

  it("is a dash for credits with no rollup, and 0 for a digest that answered with no problems", async () => {
    vi.spyOn(automationService, "getMetricsContext").mockResolvedValue(metrics());
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digest());
    const { result } = setup(useAutopilotFacts);
    await waitFor(() => { expect(result.current.openProblems).toBe("0"); });
    expect(result.current).toEqual({ creditsPerHour: "—", windowAverage: "—", rollupCount: null, openProblems: "0" });
  });

  it("goes to a dash when a refetch fails after an answer, not the old number", async () => {
    const m = vi.spyOn(automationService, "getMetricsContext").mockResolvedValue(metrics(500));
    const d = vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digest("a"));
    const { result, client } = setup(useAutopilotFacts);
    await waitFor(() => { expect(result.current.openProblems).toBe("1"); });
    expect(result.current.creditsPerHour).toBe("500 cr/h");

    m.mockRejectedValue(new Error("down"));
    d.mockRejectedValue(new Error("down"));
    await client.refetchQueries();
    await waitFor(() => { expect(result.current).toEqual(NONE); });
    // The failed read still holds the old data: the rule is the read's status, not whether data exists.
    expect(client.getQueryData(["metricsContext"])).toBeTruthy();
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
    expect(result.current.actions).toEqual(["pause", "abort"]);
  });

  it("with 20 rollups read, averages and counts the newest 10 only", async () => {
    const read = vi.spyOn(automationService, "getMetricsContext").mockResolvedValue(metrics(...Array.from({ length: 20 }, (_, i) => (i < 10 ? 100 + i : 9000))));
    vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(digest());
    const { result } = setup(() => useAutopilotFacts({ rollupLimit: 20 }));
    await waitFor(() => { expect(result.current.rollupCount).toBe(10); });
    expect(result.current.creditsPerHour).toBe("100 cr/h");
    expect(result.current.windowAverage).toBe("105 cr/h");
    expect(read).toHaveBeenCalledWith({ rollupLimit: 20 });
  });
});
