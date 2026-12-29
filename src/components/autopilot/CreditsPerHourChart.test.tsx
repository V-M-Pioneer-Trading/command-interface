import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { CreditsPerHourChart, type ChartPoint } from "./CreditsPerHourChart";
import { formatTime, timeLabels } from "./timeLabels";

const end = (hoursAgo: number) => new Date(Date.UTC(2026, 11, 10, 12) - hoursAgo * 3_600_000).toISOString();
/** Newest first, as the API sends them: hourly windows ending at 12:00 and back. */
const hours = (...perHour: (number | null)[]): ChartPoint[] => perHour.map((v, i) => ({ end: end(i), perHour: v }));
const day = (n: number) => hours(...Array.from({ length: n }, (_, i) => (i === 0 ? 1234 : 0)));
const cells = (container: HTMLElement) =>
  within(container.querySelector("details") ?? container)
    .getAllByRole("row", { hidden: true })
    .slice(1)
    .map((row) => within(row).getAllByRole("cell", { hidden: true }).map((c) => c.textContent));
const line = (container: HTMLElement) => container.querySelector(".lcars-credits-chart__line")?.getAttribute("d") ?? "";

afterEach(cleanup);

describe("timeLabels", () => {
  it("gives 24 samples at most 6 labels, the first and the last among them, each text once", () => {
    const labels = timeLabels([...day(24)].reverse());
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThanOrEqual(6);
    expect(labels[0]?.index).toBe(0);
    expect(labels.at(-1)?.index).toBe(23);
    expect(new Set(labels.map((l) => l.text)).size).toBe(labels.length);
  });

  it("labels each sample of a short series, and none for no sample", () => {
    expect(timeLabels([...day(3)].reverse()).map((l) => l.index)).toEqual([0, 1, 2]);
    expect(timeLabels([])).toEqual([]);
  });

  it("never repeats a text: samples a minute apart share minutes only once", () => {
    const close = Array.from({ length: 30 }, (_, i) => ({ end: new Date(Date.UTC(2026, 11, 10, 12, 0, i)).toISOString() }));
    const labels = timeLabels(close);
    expect(new Set(labels.map((l) => l.text)).size).toBe(labels.length);
  });
});

describe("CreditsPerHourChart", () => {
  it("prints at most 6 time labels for 24 hours and no per-sample 'n/hr' line", () => {
    const { container } = render(<CreditsPerHourChart hours={day(24)} />);
    const svg = container.querySelector("svg");
    if (!svg) throw new Error("no svg");
    const times = [...svg.querySelectorAll("text")].filter((el) => /\d{1,2}:\d{2}/.test(el.textContent));
    expect(times.length).toBeLessThanOrEqual(6);
    expect(svg.textContent).not.toMatch(/\d\/hr/);
  });

  it("is an image with the range and the latest covered value as its name", () => {
    render(<CreditsPerHourChart hours={hours(null, 1234, 0)} />);
    expect(screen.getByRole("img", { name: `Credits per hour from ${formatTime(end(2))} to ${formatTime(end(0))}, latest 1.2K` })).toBeTruthy();
  });

  it("lists one row per hour, oldest first, a dash for an hour that is not covered", () => {
    const { container } = render(<CreditsPerHourChart hours={hours(1200, null, 0)} />);
    expect(cells(container)).toEqual([
      [formatTime(end(2)), "0"],
      [formatTime(end(1)), "—"],
      [formatTime(end(0)), "1.2K"],
    ]);
  });

  it("draws no line across a gap and keeps each hour in its place", () => {
    const { container } = render(<CreditsPerHourChart hours={hours(100, 100, null, 100)} />);
    const d = line(container);
    // Two runs: the oldest hour alone, then the two newest.
    expect(d.match(/M/g)).toHaveLength(2);
    const x = [...d.matchAll(/[ML]([\d.]+),/g)].map((m) => Number(m[1]));
    expect(x.at(-1)).toBe(340);
    expect(x[0]).toBe(40);
    expect(x).toContain(240);
    expect(x).not.toContain(140);
  });

  it("draws a negative value below zero and keeps its sign", () => {
    const { container } = render(<CreditsPerHourChart hours={hours(-2500, 2500)} />);
    expect(cells(container).at(-1)?.[1]).toBe("-2.5K");
    expect(container.querySelector("svg")?.textContent).toContain("-2.5K");
  });

  it("starts closed under the summary 'Values per sample'", () => {
    const { container } = render(<CreditsPerHourChart hours={day(3)} />);
    const details = container.querySelector("details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toBe("Values per sample");
    expect(container.querySelector("caption")?.textContent).toBe("Credits per hour");
  });

  it.each([["no hour", [] as ChartPoint[]], ["no covered hour", hours(null, null)]])("says so with %s", (_name, none) => {
    const { container } = render(<CreditsPerHourChart hours={none} />);
    expect(container.querySelector("details")).toBeNull();
    expect(container.textContent).toBe("No covered hour yet");
  });
});
