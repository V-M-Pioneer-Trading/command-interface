import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { MetricsRollup } from "../../api/automationService";
import { CreditsPerHourChart } from "./CreditsPerHourChart";
import { timeLabels } from "./timeLabels";

// Newest first, as the API sends them: hourly windows ending at 12:00 on 2026-12-10 and back.
const rollups = (n: number): MetricsRollup[] =>
  Array.from({ length: n }, (_, i) => ({
    windowEnd: new Date(Date.UTC(2026, 11, 10, 12) - i * 3_600_000).toISOString(),
    creditsPerHour: i === 0 ? 1234 : 0,
  })) as MetricsRollup[];

afterEach(cleanup);

describe("timeLabels", () => {
  it("gives 24 rollups at most 6 labels, the first and the last sample among them, each text once", () => {
    const labels = timeLabels([...rollups(24)].reverse());
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThanOrEqual(6);
    expect(labels[0]?.index).toBe(0);
    expect(labels.at(-1)?.index).toBe(23);
    expect(new Set(labels.map((l) => l.text)).size).toBe(labels.length);
  });

  it("labels each sample of a short series, and none for no sample", () => {
    expect(timeLabels([...rollups(3)].reverse()).map((l) => l.index)).toEqual([0, 1, 2]);
    expect(timeLabels([])).toEqual([]);
  });

  it("never repeats a text: samples a minute apart share minutes only once", () => {
    const close = Array.from({ length: 30 }, (_, i) => ({ windowEnd: new Date(Date.UTC(2026, 11, 10, 12, 0, i)).toISOString(), creditsPerHour: 1 })) as MetricsRollup[];
    const labels = timeLabels(close);
    expect(new Set(labels.map((l) => l.text)).size).toBe(labels.length);
  });
});

describe("CreditsPerHourChart", () => {
  it("prints at most 6 time labels for 24 rollups and no per-sample 'n/hr' line", () => {
    const { container } = render(<CreditsPerHourChart rollups={rollups(24)} />);
    const times = [...container.querySelectorAll("text, li, span")].filter((el) => el.children.length === 0 && /\d{1,2}:\d{2}/.test(el.textContent));
    expect(times.length).toBeLessThanOrEqual(6);
    expect(container.textContent).not.toMatch(/\d\/hr/);
  });

  it("is an image with the range and the latest value as its name", () => {
    render(<CreditsPerHourChart rollups={rollups(24)} />);
    expect(screen.getByRole("img", { name: /1\.2K/ })).toBeTruthy();
  });
});
