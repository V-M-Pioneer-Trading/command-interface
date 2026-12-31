import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ANONYMOUS_OPERATOR, OperatorContext } from "../../context/OperatorContext";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { TradingSection } from "./TradingSection";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const good = (symbol: string, purchasePrice: number, sellPrice: number, type: string) => ({ symbol, type, tradeVolume: 20, purchasePrice, sellPrice });
const market = (symbol: string, readMin: number, tradeGoods: ReturnType<typeof good>[]) => ({ symbol, readAt: ago(readMin), imports: [], exports: [], exchange: [], tradeGoods });
const MARKETS = () => [market("X1-A-A1", 4, [good("FUEL", 72, 60, "EXPORT"), good("IRON_ORE", 41, 30, "EXPORT")]), market("X1-A-B2", 11, [good("FUEL", 90, 75, "IMPORT")]), market("X1-A-C3", 41, [good("IRON_ORE", 60, 49, "IMPORT")])];
const row = (name: string, buy: string, sell: string, p: number, s: number, buyMin: number, sellMin: number) => ({
  good: name, buyWaypointSymbol: buy, sellWaypointSymbol: sell, purchasePrice: p, sellPrice: s, difference: s - p,
  buyTradeVolume: 20, sellTradeVolume: 20, distance: 310, buyReadAt: ago(buyMin), sellReadAt: ago(sellMin),
});
const ROWS = () => [row("IRON_ORE", "X1-A-A1", "X1-A-C3", 41, 49, 4, 41), row("FUEL", "X1-A-A1", "X1-A-B2", 72, 75, 4, 11)];

interface World {
  opportunities?: () => Response;
  markets?: () => Response;
  tasks?: () => Response;
  history?: () => Response;
  supply?: () => Response;
}
let seen: string[];
let queries: string[];
function world(w: World = {}) {
  vi.stubGlobal("fetch", (input: Request) => {
    const { pathname, search } = new URL(input.url);
    seen.push(pathname);
    queries.push(pathname + search);
    const reply = (): Response => {
      if (pathname === "/api/navigation/v1/systems") return json({ data: [{ symbol: "X1-A", charted: true }, { symbol: "X1-B", charted: true }] });
      if (pathname === "/api/agent/v1/copy/ships") return json([{ symbol: "S-1", nav: { systemSymbol: "X1-A" } }]);
      if (pathname === "/api/agent/v1/copy/agent") return json({ headquarters: "X1-A-A1" });
      if (pathname === "/api/automation/v1/autopilot/ships") return (w.tasks ?? (() => json({ tasks: [] })))();
      if (pathname.endsWith("/supply-chain")) return (w.supply ?? (() => new Response(null, { status: 500 })))();
      if (/\/goods\/[^/]+\/history$/.test(pathname))
        return (w.history ?? (() => json({
          systemSymbol: "X1-A", goodSymbol: "FUEL", from: ago(3000), to: ago(0), truncated: false,
          markets: ["X1-A-A1", "X1-A-B2", "X1-A-C3"].map((waypointSymbol, i) => ({ waypointSymbol, lastSeenAt: ago(5), points: [{ at: ago(2000), purchasePrice: 70 + i, sellPrice: 60 + i }, { at: ago(100), purchasePrice: 72 + i, sellPrice: 65 + i }] })),
        })))();
      if (pathname.endsWith("/opportunities")) return (w.opportunities ?? (() => json({ systemSymbol: "X1-A", truncated: false, opportunities: ROWS() })))();
      if (pathname.endsWith("/markets")) return (w.markets ?? (() => json({ systemSymbol: "X1-A", markets: MARKETS() })))();
      return new Response(null, { status: 500 });
    };
    return Promise.resolve(reply());
  });
}
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })}>
      <OperatorContext.Provider value={ANONYMOUS_OPERATOR}>
        <TradingSection />
      </OperatorContext.Provider>
    </QueryClientProvider>,
  );
const reads = (part: string) => seen.filter((p) => p.includes(part)).length;
const rows = async () => within(await screen.findByRole("list", { name: "Opportunities" })).getAllByRole("button") as [HTMLElement, HTMLElement, ...HTMLElement[]];

beforeEach(() => { seen = []; queries = []; installMapSize(); });
afterEach(() => { cleanup(); uninstallMapSize(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

describe("Trading, opportunities", () => {
  it("reads opportunities and prices once on opening, and a picked row's history once", async () => {
    world();
    mount();
    const [ore, fuel] = await rows();
    expect(reads("/opportunities")).toBe(1);
    expect(reads("/X1-A/markets")).toBe(1);
    expect(reads("/history")).toBe(0);
    fireEvent.click(fuel);
    await screen.findByRole("img", { name: /FUEL/ });
    fireEvent.click(ore);
    await screen.findByRole("img", { name: /IRON_ORE/ });
    fireEvent.click(fuel);
    fireEvent.click(screen.getByRole("button", { name: "Prices of this good ›" }));
    await screen.findByRole("list", { name: "Goods" });
    expect(seen.filter((p) => p.includes("/history"))).toEqual(["/api/market/v1/systems/X1-A/goods/FUEL/history", "/api/market/v1/systems/X1-A/goods/IRON_ORE/history"]);
    expect(reads("/opportunities")).toBe(1);
    expect(reads("/X1-A/markets")).toBe(1);
  });

  it("dims a row with an old price, says so, and gives the reason on its card", async () => {
    world();
    mount();
    const [ore, fuel] = await rows();
    expect(ore.textContent).toContain("old price");
    expect(ore.className).toContain("--old");
    expect(fuel.textContent).toContain("free");
    expect(fuel.className).not.toContain("--old");
    fireEvent.click(ore);
    const card = await screen.findByRole("region", { name: "Opportunity" });
    expect(card.textContent).toContain("read 41 min ago");
    expect(card.textContent).toContain("No ship flies it: a price is older than 30 min.");
    expect(within(card).getByRole("link", { name: "Show on map ›" }).getAttribute("href")).toBe("#/system/X1-A/place/X1-A-A1");
    fireEvent.click(fuel);
    expect(screen.getByRole("region", { name: "Opportunity" }).textContent).not.toMatch(/No ship flies it:|weight/);
  });

  it("links the ship that flies a row", async () => {
    world({ tasks: () => json({ tasks: [{ shipSymbol: "S-7", taskKind: "trade", tradeSymbol: "FUEL", marketWaypoint: "X1-A-A1", destinationWaypoint: "X1-A-B2" }] }) });
    mount();
    const [, fuel] = await rows();
    await screen.findByText("flown");
    fireEvent.click(fuel);
    expect(screen.getByRole("link", { name: "Flown by S-7 ›" }).getAttribute("href")).toBe("#/ship/S-7");
  });

  it("says no state and no reason while the task read failed", async () => {
    world({ tasks: () => json({ error: "down" }, 500) });
    mount();
    const [, fuel] = await rows();
    fireEvent.click(fuel);
    expect(fuel.textContent).not.toContain("free");
    expect(screen.getByRole("region", { name: "Opportunity" }).textContent).not.toContain("No ship flies it");
  });

  it("says the answer was cut", async () => {
    world({ opportunities: () => json({ systemSymbol: "X1-A", truncated: true, opportunities: ROWS() }) });
    mount();
    await rows();
    expect(screen.getByText(/The service left some out/)).toBeTruthy();
  });

  const none = () => json({ systemSymbol: "X1-A", truncated: false, opportunities: [] });
  it("says Not stored yet when no market is stored", async () => {
    world({ opportunities: none, markets: () => json({ systemSymbol: "X1-A", markets: [] }) });
    mount();
    expect(await screen.findByText("No market of X1-A is stored, so there are no prices to compare.")).toBeTruthy();
    expect(screen.getByText("Not stored yet")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Opportunities" })).toBeNull();
  });

  it("says nothing is worth trading when priced markets are stored", async () => {
    world({ opportunities: none });
    mount();
    expect(await screen.findByText("No trade listed")).toBeTruthy();
    expect(screen.queryByText("Not stored yet")).toBeNull();
  });

  it("shows a failed read as its error", async () => {
    world({ opportunities: () => json({ error: { message: "the store is unavailable" } }, 503) });
    mount();
    expect(await screen.findByText("the store is unavailable")).toBeTruthy();
    expect(screen.queryByText("Not stored yet")).toBeNull();
  });
});

describe("Trading, Made from (meta#523)", () => {
  const supply = () => json({
    goodSymbol: "FUEL", systemSymbol: "X1-A", known: true, truncated: false, marketsStored: 3,
    goods: [{ symbol: "FUEL", madeFrom: ["HYDROCARBON"] }, { symbol: "HYDROCARBON", madeFrom: [], exportedBy: [] }],
    usedFor: [{ symbol: "IRON" }],
  });

  it("reads nothing before a good is opened, then once per good, and a named good opens its prices", async () => {
    world({ supply });
    mount();
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "Prices" }));
    expect(reads("/supply-chain")).toBe(0);
    fireEvent.click(within(screen.getByRole("list", { name: "Goods" })).getByRole("button", { name: /FUEL/ }));
    const list = await screen.findByRole("list", { name: "Inputs of FUEL" });
    expect(reads("/supply-chain")).toBe(1);
    fireEvent.click(within(list).getByRole("button", { name: "HYDROCARBON" }));
    const card = await screen.findByRole("region", { name: "Prices of HYDROCARBON" });
    expect(card.textContent).toContain("No stored market of X1-A trades it.");
    expect(document.activeElement).toBe(within(card).getByRole("heading"));
    await vi.waitFor(() => { expect(reads("/supply-chain")).toBe(2); });
  });

  it("says a failed read once", async () => {
    world({ supply: () => json({ error: { message: "the store is unavailable" } }, 503) });
    mount();
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "Prices" }));
    fireEvent.click(within(screen.getByRole("list", { name: "Goods" })).getByRole("button", { name: /FUEL/ }));
    await screen.findByText("the store is unavailable");
    expect(screen.getAllByText("the store is unavailable")).toHaveLength(1);
  });

  it("opens the good a link names, on its system", async () => {
    world({ supply });
    window.history.replaceState(null, "", "#/trading/X1-B/FUEL");
    mount();
    expect(await screen.findByRole("region", { name: "Prices of FUEL" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "System: X1-B" })).toBeTruthy();
    expect(window.location.hash).toBe("#/trading");
  });
});

describe("Trading, strip and prices", () => {
  it("counts the markets read in the last 30 minutes and dashes an unanswered count", async () => {
    world({ markets: () => json({ error: "no" }, 500) });
    mount();
    await rows();
    expect(screen.getByTestId("trading-strip").textContent).toContain("— markets stored · — read in the last 30 min");
    cleanup();
    world();
    mount();
    await rows();
    expect((await screen.findByTestId("trading-strip")).textContent).toContain("3 markets stored · 2 read in the last 30 min");
  });

  it("shows one market per row with the best marked and the history of the picked one", async () => {
    world();
    mount();
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "Prices" }));
    fireEvent.click(within(screen.getByRole("list", { name: "Goods" })).getByRole("button", { name: /FUEL/ }));
    const card = await screen.findByRole("region", { name: "Prices of FUEL" });
    expect(card.textContent).toContain("cheapest at A1 · 72");
    expect(card.textContent).toContain("best paid at B2 · 75");
    await screen.findByRole("img", { name: /FUEL at A1/ });
    fireEvent.click(within(card).getByRole("button", { name: /B2/ }));
    await screen.findByRole("img", { name: /FUEL at B2/ });
    expect(reads("/history")).toBe(1);
    expect(screen.getByRole("link", { name: "Show this market on the map ›" }).getAttribute("href")).toBe("#/system/X1-A/place/X1-A-B2");
  });

  it("reads the other system when it is chosen", async () => {
    world();
    mount();
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "System: X1-A" }));
    fireEvent.click(screen.getByRole("button", { name: "X1-B" }));
    await screen.findByRole("button", { name: "System: X1-B" });
    await vi.waitFor(() => { expect(reads("/X1-B/opportunities")).toBe(1); });
  });
});

/** One market's history of two changes at A1 and B2: [bought, sold] per point. */
const historyOf = (points: Record<string, [number, number, number][]>, truncated = false) => () =>
  json({
    systemSymbol: "X1-A", goodSymbol: "FUEL", from: ago(3000), to: ago(0), truncated,
    markets: Object.entries(points).map(([waypointSymbol, list]) => ({
      waypointSymbol, lastSeenAt: ago(5), points: list.map(([min, purchasePrice, sellPrice]) => ({ at: ago(min), purchasePrice, sellPrice })),
    })),
  });
const openFuel = async () => {
  const [, fuel] = await rows();
  fireEvent.click(fuel);
  return screen.findByRole("region", { name: "Opportunity" });
};
const openPrices = async () => {
  await rows();
  fireEvent.click(screen.getByRole("button", { name: "Prices" }));
  fireEvent.click(within(screen.getByRole("list", { name: "Goods" })).getByRole("button", { name: /FUEL/ }));
  return screen.findByRole("region", { name: "Prices of FUEL" });
};
const chartTexts = (chart: Element) => [...chart.querySelectorAll("text")].map((t) => t.textContent);

describe("Trading, the numbers", () => {
  it("puts each price, batch and cost where it belongs", async () => {
    world();
    mount();
    const [, fuel] = await rows();
    expect(fuel.textContent).toContain("+ 3+ 60");
    const card = await openFuel();
    expect(card.textContent).toContain("Buy at A172read");
    expect(card.textContent).toContain("Sell at B275read");
    expect(card.textContent).toMatch(/Costs to buy a batch1[.,]440 cr/);
    const chart = await screen.findByRole("img", { name: /FUEL/ });
    expect(chart.getAttribute("aria-label")).toContain("Sell at B2 now 66, Buy at A1 now 72");
    // Fitted to 61..72, not to zero.
    expect(chart.getAttribute("aria-label")).toContain("scale 59 to 74");
  });

  it("asks for the history since before any reset", async () => {
    world();
    mount();
    await openFuel();
    await screen.findByRole("img", { name: /FUEL/ });
    expect(queries).toContain("/api/market/v1/systems/X1-A/goods/FUEL/history?from=2000-01-01T00%3A00%3A00Z");
  });

  it("says the history was cut, on both cards", async () => {
    world({ history: historyOf({ "X1-A-A1": [[100, 72, 60]], "X1-A-B2": [[100, 90, 75]] }, true) });
    mount();
    await openFuel();
    expect(await screen.findByText(/the history was cut/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Prices of this good ›" }));
    expect(await screen.findByRole("region", { name: "Prices of FUEL" })).toBeTruthy();
    expect(await screen.findByText(/the history was cut/)).toBeTruthy();
  });

  it("says the history's own low and high on the Prices card", async () => {
    world({ history: historyOf({ "X1-A-A1": [[2000, 1000, 940], [100, 1070, 1010]] }) });
    mount();
    const card = await openPrices();
    const chart = await screen.findByRole("img", { name: /FUEL at A1/ });
    expect(chart.getAttribute("aria-label")).toMatch(/Sells at now 1[.,]070, Buys at now 1[.,]010; low 940, high 1[.,]070/);
    expect(card.textContent).toMatch(/low 940 · high 1[.,]070/);
    expect(chartTexts(chart)).toContain("940");
    expect(chartTexts(chart)).not.toContain("920");
    expect(chartTexts(chart).join(" ")).not.toMatch(/1[.,]090/);
  });

  it("prints each time label once, and the date of a single stored point", async () => {
    const noon = new Date(2026, 11, 29, 2).getTime();
    const at = (h: number) => (Date.now() - (noon + h * 3_600_000)) / 60_000;
    vi.useFakeTimers({ toFake: ["Date"], now: noon + 40 * 3_600_000 });
    world({ history: historyOf({ "X1-A-A1": [[at(0), 70, 60], [at(40), 72, 65]] }) });
    mount();
    await openPrices();
    const chart = await screen.findByRole("img", { name: /FUEL at A1/ });
    const days = chartTexts(chart).filter((t) => t.includes("Dec"));
    expect(days.length).toBeGreaterThan(1);
    expect(new Set(days).size).toBe(days.length);
    cleanup();
    vi.useRealTimers();
    world({ history: () => json({ systemSymbol: "X1-A", goodSymbol: "FUEL", truncated: false, markets: [{ waypointSymbol: "X1-A-A1", points: [{ at: "2026-12-29T12:00:00Z", purchasePrice: 72, sellPrice: 60 }] }] }) });
    mount();
    await openPrices();
    const one = await screen.findByRole("img", { name: /FUEL at A1/ });
    expect(chartTexts(one).filter((t) => t.includes("Dec"))).toHaveLength(1);
  });

  it("claims a gap only where there are two lines", async () => {
    world({ history: historyOf({ "X1-A-A1": [[100, 72, 60]] }) });
    mount();
    const card = await openFuel();
    await screen.findByRole("img", { name: /FUEL/ });
    expect(card.textContent).not.toContain("the gap is the profit");
    cleanup();
    world();
    mount();
    await openFuel();
    expect(await screen.findByText("the gap is the profit per unit")).toBeTruthy();
  });

  it("colours flown green and an old price yellow", async () => {
    world({ tasks: () => json({ tasks: [{ shipSymbol: "S-7", taskKind: "trade", tradeSymbol: "FUEL", marketWaypoint: "X1-A-A1", destinationWaypoint: "X1-A-B2" }] }) });
    mount();
    const [ore] = await rows();
    expect((await screen.findByText("flown")).className).toContain("lcars-trading__gain");
    expect(within(ore).getByText("old price").className).toContain("lcars-trading__old");
  });

  it("keeps the focus on the system menu when another system is picked", async () => {
    world();
    mount();
    await rows();
    const trigger = screen.getByRole("button", { name: "System: X1-A" });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "X1-B" }));
    const after = await screen.findByRole("button", { name: "System: X1-B" });
    expect(document.activeElement).toBe(after);
  });
});
