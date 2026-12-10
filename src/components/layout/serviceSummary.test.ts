import { describe, expect, it } from "vitest";
import type { HealthResult } from "../../api/healthService";
import { summarizeServices } from "./serviceSummary";

const r = (label: string, status: HealthResult["status"]): HealthResult => ({ key: label, label, status });

describe("summarizeServices", () => {
  it("all up: n/n, tone up", () => {
    expect(summarizeServices([r("Agent", "up"), r("Fleet", "up")], 2)).toEqual({ tone: "up", label: "2/2 services" });
  });

  it("one down: up count over total, naming it", () => {
    expect(summarizeServices([r("Agent", "up"), r("Fleet", "down")], 2)).toEqual({
      tone: "down",
      label: "1/2 services · Fleet down",
    });
  });

  it("several down: names the first failing one in list order", () => {
    expect(summarizeServices([r("Agent", "up"), r("Fleet", "down"), r("Auth", "down")], 3).label).toBe(
      "1/3 services · Fleet down",
    );
  });

  it("before the first answer: a dash over the total, tone unknown", () => {
    expect(summarizeServices(undefined, 6)).toEqual({ tone: "unknown", label: "–/6 services" });
  });
});
