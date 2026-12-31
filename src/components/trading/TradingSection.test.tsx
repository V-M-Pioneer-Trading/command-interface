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
}
let seen: string[];
function world(w: World = {}) {
  vi.stubGlobal("fetch", (input: Request) => {
    const { pathname } = new URL(input.url);
    seen.push(pathname);
    const reply = (): Response => {
      if (pathname === "/api/navigation/v1/systems") return json({ data: [{ symbol: "X1-A", charted: true }, { symbol: "X1-B", charted: true }] });
      if (pathname === "/api/agent/v1/copy/ships") return json([{ symbol: "S-1", nav: { systemSymbol: "X1-A" } }]);
      if (pathname === "/api/agent/v1/copy/agent") return json({ headquarters: "X1-A-A1" });
      if (pathname === "/api/automation/v1/autopilot/ships") return (w.tasks ?? (() => json({ tasks: [] })))();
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

beforeEach(() => { seen = []; installMapSize(); });
afterEach(() => { cleanup(); uninstallMapSize(); vi.unstubAllGlobals(); });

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
    expect(await screen.findByText("Nothing worth trading")).toBeTruthy();
    expect(screen.queryByText("Not stored yet")).toBeNull();
  });

  it("shows a failed read as its error", async () => {
    world({ opportunities: () => json({ error: { message: "the store is unavailable" } }, 503) });
    mount();
    expect(await screen.findByText("the store is unavailable")).toBeTruthy();
    expect(screen.queryByText("Not stored yet")).toBeNull();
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
