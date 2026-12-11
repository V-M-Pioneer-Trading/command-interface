import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { MetricsRollup } from "../../api/automationService";
import { CreditsPerHourChart } from "./CreditsPerHourChart";
import { formatTime, timeLabels } from "./timeLabels";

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
    const svg = container.querySelector("svg");
    if (!svg) throw new Error("no svg");
    const times = [...svg.querySelectorAll("text")].filter((el) => /\d{1,2}:\d{2}/.test(el.textContent));
    expect(times.length).toBeLessThanOrEqual(6);
    expect(svg.textContent).not.toMatch(/\d\/hr/);
  });

  it("is an image with the range and the latest value as its name", () => {
    render(<CreditsPerHourChart rollups={rollups(24)} />);
    expect(screen.getByRole("img", { name: /1\.2K/ })).toBeTruthy();
  });

  it("lists one table row per sample, oldest first, in a details after the svg", () => {
    const { container } = render(<CreditsPerHourChart rollups={rollups(20)} />);
    const details = container.querySelector("details");
    if (!details) throw new Error("no details");
    expect(container.querySelector("svg")?.contains(details)).toBe(false);
    const rows = within(details).getAllByRole("row", { hidden: true }).slice(1);
    expect(rows).toHaveLength(20);
    const table = rows.map((row) => within(row).getAllByRole("cell", { hidden: true }).map((c) => c.textContent));
    expect(table.at(0)).toEqual([formatTime(new Date(Date.UTC(2026, 11, 10, 12) - 19 * 3_600_000).toISOString()), "0"]);
    expect(table.at(-1)).toEqual([formatTime(new Date(Date.UTC(2026, 11, 10, 12)).toISOString()), "1.2K"]);
  });

  it("lists a single sample as one row", () => {
    const { container } = render(<CreditsPerHourChart rollups={rollups(1)} />);
    expect(container.querySelectorAll("details tbody tr")).toHaveLength(1);
  });

  it("keeps the sign of a negative value", () => {
    const negative = [{ windowEnd: new Date(Date.UTC(2026, 11, 10, 12)).toISOString(), creditsPerHour: -2500 }] as MetricsRollup[];
    const { container } = render(<CreditsPerHourChart rollups={negative} />);
    expect(container.querySelector("details tbody td:last-child")?.textContent).toBe("-2.5K");
  });

  it("starts closed under the summary 'Values per sample'", () => {
    const { container } = render(<CreditsPerHourChart rollups={rollups(3)} />);
    const details = container.querySelector("details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toBe("Values per sample");
    expect(container.querySelector("caption")?.textContent).toBe("Credits per hour");
  });

  it("has no details without rollups", () => {
    const { container } = render(<CreditsPerHourChart rollups={[]} />);
    expect(container.querySelector("details")).toBeNull();
    expect(container.textContent).toBe("No rollups yet");
  });
});
