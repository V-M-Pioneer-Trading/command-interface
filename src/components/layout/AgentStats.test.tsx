import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentService, type AgentRank } from "../../api/agentService";
import { ApiError } from "../../api/client";
import { AgentStats } from "./AgentStats";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (ms: number) => new Date(NOW + ms).toISOString();

const TOP = [
  { symbol: "FIRST", credits: 3000 },
  { symbol: "SECOND", credits: 2000 },
  { symbol: "THIRD", credits: 1000 },
];
const answer = (over: Partial<AgentRank> = {}): AgentRank => ({
  ranking: { rank: 37, agents: 127, top: TOP, computedAt: "2026-12-30T11:30:00.000Z" },
  nextResetAt: at((6 * 24 + 9) * HOUR + 20 * MINUTE),
  ...over,
});
const ranked = (rank: number, top = TOP) => ({ rank, agents: 127, top, computedAt: "2026-12-30T11:30:00.000Z" });

const rankRead = (...answers: (AgentRank | Error)[]) => {
  const spy = vi.spyOn(agentService, "getRank");
  answers.forEach((a, i) => {
    const last = i === answers.length - 1;
    if (a instanceof Error) spy[last ? "mockRejectedValue" : "mockRejectedValueOnce"](a);
    else spy[last ? "mockResolvedValue" : "mockResolvedValueOnce"](a);
  });
  return spy;
};

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function mount() {
  // The app's defaults (main.tsx), so a retry the query does not switch off shows up here.
  const client = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
  render(
    <QueryClientProvider client={client}>
      <AgentStats />
    </QueryClientProvider>,
  );
  await pass(10);
}

/** The text of the stat that starts with `label`. */
const stat = (label: string) =>
  [...document.querySelectorAll(".lcars-agent-stats__stat")].map((e) => e.textContent).find((t) => t.startsWith(label));
const rankButton = () => screen.getByRole("button", { name: /^RANK/ });
const rows = () => screen.getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(agentService, "getAgent").mockResolvedValue({
    accountId: "a", symbol: "US", headquarters: "X1-A-A1", credits: 175_000, startingFaction: "COSMIC", shipCount: 2,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("rank and time to reset in the stats (meta#526)", () => {
  it("shows both next to the credits, from one read", async () => {
    const read = rankRead(answer());
    await mount();
    expect(stat("RANK")).toContain("37 of 127");
    expect(stat("RESET IN")).toBe("RESET IN 6 d 9 h");
    const labels = [...document.querySelectorAll(".lcars-agent-stats__stat")].map((e) => e.textContent.split(" ")[0]);
    expect(labels.slice(0, 3)).toEqual(["CREDITS", "RANK", "RESET"]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("counts hours and minutes on the last day, on the shared clock, with no new read", async () => {
    const read = rankRead(answer({ nextResetAt: at(9 * HOUR + 12 * MINUTE) }));
    await mount();
    expect(stat("RESET IN")).toBe("RESET IN 9 h 12 min");
    await pass(5 * MINUTE);
    expect(stat("RESET IN")).toBe("RESET IN 9 h 7 min");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("never shows a zero or a negative: the last seconds are a minute, a time that has passed is —", async () => {
    rankRead(answer({ nextResetAt: at(MINUTE) }));
    await mount();
    await pass(30_000);
    expect(stat("RESET IN")).toBe("RESET IN 0 h 1 min");
    await pass(30_000);
    expect(stat("RESET IN")).toBe("RESET IN —");
    await pass(2 * MINUTE);
    expect(stat("RESET IN")).toBe("RESET IN —");
  });

  it("reads an instant, whatever offset it is written in", async () => {
    rankRead(answer({ nextResetAt: "2026-12-30T16:00:00+02:00" }));
    await mount();
    expect(stat("RESET IN")).toBe("RESET IN 2 h 0 min");
  });

  it("shows — for the rank while nothing is stored, with the reset still known", async () => {
    rankRead(answer({ ranking: null }));
    await mount();
    expect(stat("RANK")).toContain("—");
    expect(stat("RESET IN")).toBe("RESET IN 6 d 9 h");
  });

  it("shows — for an unknown reset with the rank still known", async () => {
    rankRead(answer({ nextResetAt: null }));
    await mount();
    expect(stat("RANK")).toContain("37 of 127");
    expect(stat("RESET IN")).toBe("RESET IN —");
  });

  it("shows — while the read is unanswered and after it failed, asking once", async () => {
    const read = rankRead(new ApiError(500, "boom"));
    await mount();
    await pass(MINUTE);
    expect(stat("RANK")).toContain("—");
    expect(stat("RESET IN")).toBe("RESET IN —");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("reads again after 10 minutes and shows — instead of the old numbers when that fails", async () => {
    const read = rankRead(answer(), new ApiError(503, "busy"));
    await mount();
    await pass(10 * MINUTE - 1000);
    expect(read).toHaveBeenCalledTimes(1);
    await pass(2000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(stat("RANK")).toContain("—");
    expect(stat("RANK")).not.toContain("37");
    expect(stat("RESET IN")).toBe("RESET IN —");
  });
});

describe("the rank list (meta#526)", () => {
  const open = async () => {
    fireEvent.click(rankButton());
    await pass(10);
  };

  it("lists the first three with their credits, our line with its place, and when it was worked out", async () => {
    rankRead(answer());
    await mount();
    await open();
    expect(rows()).toEqual([
      `1FIRST${(3000).toLocaleString()}`,
      `2SECOND${(2000).toLocaleString()}`,
      `3THIRD${(1000).toLocaleString()}`,
      "37US",
    ]);
    const when = new Date("2026-12-30T11:30:00.000Z").toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    expect(screen.getByText(`Worked out ${when}`)).toBeTruthy();
  });

  it("shows our line once when we are among the first three, and gives equal credits one place", async () => {
    rankRead(answer({ ranking: ranked(1, [{ symbol: "FIRST", credits: 3000 }, { symbol: "US", credits: 3000 }, { symbol: "THIRD", credits: 1000 }]) }));
    await mount();
    await open();
    expect(rows()).toEqual([
      `1FIRST${(3000).toLocaleString()}`,
      `1US${(3000).toLocaleString()}`,
      `3THIRD${(1000).toLocaleString()}`,
    ]);
    expect(screen.getAllByRole("listitem")[1]?.getAttribute("aria-current")).toBe("true");
  });

  it("shows — in the list while nothing is stored", async () => {
    rankRead(answer({ ranking: null }));
    await mount();
    await open();
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(document.querySelector(".lcars-band-menu__popover")?.textContent).toBe("—");
  });

  it("closes on Escape and gives the focus back to the rank", async () => {
    rankRead(answer());
    await mount();
    await open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(document.activeElement).toBe(rankButton());
  });
});
