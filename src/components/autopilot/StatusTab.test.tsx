import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentService, type Ship } from "../../api/agentService";
import { automationService, type Anomaly, type ShipEvaluation } from "../../api/automationService";
import { AlertProvider } from "../../context/AlertProvider";
import { queryKeys } from "../../hooks/queryKeys";
import { StatusTab } from "./StatusTab";
import { fleetEarnings } from "../../testing/earnings";

const ship = (symbol: string) =>
  ({
    symbol,
    nav: { systemSymbol: "X1-A", waypointSymbol: "X1-A-A1", status: "DOCKED", route: { destination: { symbol: "X1-A-Z9" } } },
    fuel: { current: 1, capacity: 1 },
    cargo: { units: 0, capacity: 1 },
  }) as Ship;
const anomaly = (dedupeKey: string, detectedAt = "2026-12-10T10:00:00Z", over: Partial<Anomaly> = {}) =>
  ({ id: `${dedupeKey}-${detectedAt}`, type: "earnings_stalled", dedupeKey, detectedAt, detail: { minutes: 60 }, deliveredAt: null, deliveryAttempts: 0, acknowledgement: null, ...over }) as Anomaly;
const digest = (...anomalies: Anomaly[]) => ({ anomalies, events: [] });
const evaluation = (shipSymbol: string) =>
  ({
    shipSymbol,
    status: "evaluated",
    current: { kind: "mining", target: "X1-A-B1", creditsPerHour: 100 },
    options: [{ kind: "scout", target: "X1-A-M5", creditsPerHour: 200, differencePercent: 0 }],
    unable: [],
    pinnedKind: null,
  }) as unknown as ShipEvaluation;

let client: QueryClient;
function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <StatusTab />
      </AlertProvider>
    </QueryClientProvider>,
  );
}

const getShips = () => vi.spyOn(agentService, "getShips");
const getDigest = () => vi.spyOn(automationService, "getAnomaliesDigest");
const getEvaluation = () => vi.spyOn(automationService, "getEvaluation");
const settle = async () => { for (let i = 0; i < 3; i++) await act(() => new Promise((r) => setTimeout(r, 10))); };
const refetch = async (queryKey: readonly unknown[]) => { await act(() => client.refetchQueries({ queryKey })); await settle(); };
const pollDigest = () => refetch(queryKeys.anomaliesDigest());
const pollShips = () => refetch(queryKeys.ships());

/** The row button of the list that names `text`. */
const row = (text: string | RegExp) => {
  const list = screen.getByRole("region", { name: "Problems and plan" });
  const button = within(list).getByText(text).closest("button");
  if (!button) throw new Error(`no row ${String(text)}`);
  return button;
};
const card = (name: "Problem" | "Ship") => screen.getByRole("region", { name });
const heading = (name: "Problem" | "Ship") => within(card(name)).getByRole("heading").textContent;
const why = () => screen.getByRole("button", { name: "Why this and not something else?" });

beforeEach(() => {
  vi.spyOn(agentService, "getFleetEarnings").mockResolvedValue(fleetEarnings([]));
  vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
  getDigest().mockResolvedValue(digest());
  getShips().mockResolvedValue([ship("S-1"), ship("S-2")]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Status tab: the pick", () => {
  it("picks the first problem even when the ships answered before the digest", async () => {
    let answer: (v: ReturnType<typeof digest>) => void = () => undefined;
    getDigest().mockReturnValue(new Promise((r) => { answer = r; }));
    mount();
    await settle();
    expect(heading("Ship")).toBe("S-1");
    await act(() => { answer(digest(anomaly("a"))); return Promise.resolve(); });
    await settle();
    expect(heading("Problem")).toBe("Earnings stalled");
    expect(row("Earnings stalled").getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps a picked problem through a failed digest poll, and shows the first ship meanwhile", async () => {
    const read = getDigest().mockRejectedValueOnce(new Error("down"));
    mount();
    await settle();
    expect(heading("Ship")).toBe("S-1");
    read.mockResolvedValue(digest(anomaly("a", "2026-12-10T10:00:00Z"), anomaly("b", "2026-12-10T09:00:00Z", { type: "ship_idle" })));
    await pollDigest();
    expect(heading("Problem")).toBe("Earnings stalled");
    fireEvent.click(row("Ship idle"));
    read.mockRejectedValue(new Error("down"));
    await pollDigest();
    expect(heading("Ship")).toBe("S-1");
    expect(screen.queryByText("No open problems")).toBeNull();
    read.mockResolvedValue(digest(anomaly("a", "2026-12-10T10:00:00Z"), anomaly("b", "2026-12-10T09:00:00Z", { type: "ship_idle" })));
    await pollDigest();
    expect(heading("Problem")).toBe("Ship idle");
  });

  it("keeps a picked ship through a digest and a ships poll that fail and recover", async () => {
    const problems = getDigest().mockResolvedValue(digest(anomaly("a")));
    const ships = getShips();
    mount();
    await settle();
    fireEvent.click(row("S-2"));
    problems.mockRejectedValue(new Error("down"));
    await pollDigest();
    expect(heading("Ship")).toBe("S-2");
    problems.mockResolvedValue(digest(anomaly("a")));
    await pollDigest();
    ships.mockRejectedValue(new Error("down"));
    await pollShips();
    expect(heading("Problem")).toBe("Earnings stalled");
    ships.mockResolvedValue([ship("S-1"), ship("S-2")]);
    await pollShips();
    expect(heading("Ship")).toBe("S-2");
  });

  it("gives the pick of a ship that is gone to the first row, for good", async () => {
    const ships = getShips();
    mount();
    await settle();
    fireEvent.click(row("S-2"));
    ships.mockResolvedValue([ship("S-1")]);
    await pollShips();
    expect(heading("Ship")).toBe("S-1");
    ships.mockResolvedValue([ship("S-1"), ship("S-2")]);
    await pollShips();
    expect(heading("Ship")).toBe("S-1");
  });

  it("keeps the pick of a problem that is gone, says so, and shows it again when it is listed again", async () => {
    const both = digest(anomaly("a"), anomaly("b", "2026-12-10T09:00:00Z", { type: "ship_idle" }));
    const problems = getDigest().mockResolvedValue(both);
    mount();
    await settle();
    fireEvent.click(row("Ship idle"));
    problems.mockResolvedValue(digest(anomaly("a")));
    await pollDigest();
    expect(card("Problem").textContent).toBe("This problem is no longer in the digest.");
    problems.mockResolvedValue(both);
    await pollDigest();
    expect(heading("Problem")).toBe("Ship idle");
  });
});

describe("Status tab: the cards", () => {
  it("shows a problem's words, and ship links only for a ship the ships read holds", async () => {
    getDigest().mockResolvedValue(
      digest(
        anomaly("a", "2026-12-10T10:00:00Z", { type: "ship_idle", detail: { shipSymbol: "S-2" } }),
        anomaly("b", "2026-12-10T09:00:00Z", { type: "ship_idle", detail: { shipSymbol: "S-9" } }),
      ),
    );
    mount();
    await settle();
    expect(card("Problem").textContent).toContain("since ");
    expect(card("Problem").textContent).toContain("fired 1×");
    expect(within(card("Problem")).getByRole("link", { name: "Show on map ›" }).getAttribute("href")).toBe("#/system/X1-A/ship/S-2");
    fireEvent.click(row("S-9"));
    expect(within(card("Problem")).queryByRole("link")).toBeNull();
  });

  it("closes open Details on another problem", async () => {
    getDigest().mockResolvedValue(digest(anomaly("a"), anomaly("b", "2026-12-10T09:00:00Z", { type: "ship_idle" })));
    mount();
    await settle();
    fireEvent.click(within(card("Problem")).getByRole("button", { name: /^Details/ }));
    expect(card("Problem").querySelector("pre")).not.toBeNull();
    fireEvent.click(row("Ship idle"));
    expect(card("Problem").querySelector("pre")).toBeNull();
  });

  it("shows a ship's task, target and pin", async () => {
    vi.spyOn(automationService, "getShipTasks").mockResolvedValue([
      { shipSymbol: "S-1", taskKind: "mining", phase: "EXTRACT", asteroidWaypoint: "X1-A-B7", pinnedKind: "mining", unable: [] } as never,
    ]);
    mount();
    await settle();
    const text = card("Ship").textContent;
    expect(text).toContain("Docked at X1-A-A1");
    expect(text).toContain("Mining · extract");
    expect(text).toContain("X1-A-B7");
    expect(text).toContain("Pinned to Mining");
    expect(within(card("Ship")).getByRole("link", { name: "Open ship ›" }).getAttribute("href")).toBe("#/ship/S-1");
  });

  it("says Task unknown with a dash for a failed task read", async () => {
    vi.spyOn(automationService, "getShipTasks").mockRejectedValue(new Error("down"));
    mount();
    await settle();
    expect(card("Ship").textContent).toContain("Task unknown");
    expect(card("Ship").textContent).not.toContain("Idle pool");
  });

  it("says No ships and draws no card", async () => {
    getShips().mockResolvedValue([]);
    mount();
    await settle();
    expect(screen.getByText("No ships")).toBeTruthy();
    expect(screen.queryByRole("region", { name: /^(Ship|Problem)$/ })).toBeNull();
  });
});

describe("Status tab: why this work", () => {
  it("reads nothing before a press, and one evaluation per press for that ship", async () => {
    const read = getEvaluation().mockResolvedValue([evaluation("S-2")]);
    mount();
    await settle();
    fireEvent.click(row("S-2"));
    await pollShips();
    await pollDigest();
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(why());
    await settle();
    expect(read.mock.calls).toEqual([[["S-2"]]]);
    expect(card("Ship").textContent).toContain("Now: Mining, 100 credits/h");
    expect(card("Ship").textContent).toContain("Best: Scout X1-A-M5, 200 credits/h");
    await pollShips();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("never shows a late answer on another ship or a problem, nor on the way back", async () => {
    getDigest().mockResolvedValue(digest(anomaly("a")));
    let answer: (v: ShipEvaluation[]) => void = () => undefined;
    getEvaluation().mockReturnValue(new Promise((r) => { answer = r; }));
    mount();
    await settle();
    fireEvent.click(row("S-1"));
    fireEvent.click(why());
    fireEvent.click(row("S-2"));
    await act(() => { answer([evaluation("S-1")]); return Promise.resolve(); });
    await settle();
    expect(card("Ship").textContent).not.toContain("Now:");
    fireEvent.click(row("Earnings stalled"));
    expect(card("Problem").textContent).not.toContain("Now:");
    fireEvent.click(row("S-1"));
    expect(card("Ship").textContent).not.toContain("Now:");
  });

  it("alerts a failed read once, with no retry", async () => {
    const read = getEvaluation().mockRejectedValue(new Error("planner is down"));
    mount();
    await settle();
    fireEvent.click(why());
    await settle();
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual(["planner is down"]);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("Status tab: a worn ship (meta#528)", () => {
  it("words it and links to the ship's Parts, also for a ship the ships read does not hold", async () => {
    const worn = (key: string, at: string, shipSymbol: string) =>
      anomaly(key, at, { type: "ship_condition_low" as Anomaly["type"], detail: { shipSymbol, part: "engine", conditionPercent: 41, thresholdPercent: 50 } });
    getDigest().mockResolvedValue(digest(worn("a", "2026-12-10T10:00:00Z", "S-2"), worn("b", "2026-12-10T09:00:00Z", "S-9"), anomaly("c", "2026-12-10T08:00:00Z", { type: "ship_idle", detail: { shipSymbol: "S-1" } })));
    mount();
    await settle();
    const link = () => within(card("Problem")).queryByRole("link", { name: "Repair in Parts ›" });
    expect(heading("Problem")).toBe("Ship condition low");
    expect(card("Problem").textContent).toContain("Engine at 41 % on S-2 (limit 50 %)");
    expect(link()?.getAttribute("href")).toBe("#/ship/S-2/parts");
    fireEvent.click(row(/^S-9/));
    expect(link()?.getAttribute("href")).toBe("#/ship/S-9/parts");
    fireEvent.click(row("Ship idle"));
    expect(link()).toBeNull();
  });
});
