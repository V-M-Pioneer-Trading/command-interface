import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { marketService, type SupplyChain } from "../../api/marketService";
import { navigationService, type Market, type Waypoint } from "../../api/navigationService";
import { MarketTool } from "../overview/MarketTool";
import { MadeFrom } from "./MadeFrom";
import { UsedFor } from "./UsedFor";

// meta#523: "Made from" and "Used for", one read per good.

const chain = (goodSymbol: string, made: Record<string, [string[], string[]?]>, extra: Partial<SupplyChain> = {}): SupplyChain => ({
  goodSymbol, systemSymbol: "X1-A", known: true, truncated: false, marketsStored: 3,
  goods: Object.entries(made).map(([symbol, [madeFrom, exportedBy = []]]) => ({ symbol, madeFrom, exportedBy })),
  usedFor: [],
  ...extra,
});
const FAB = chain("FAB_MATS", { FAB_MATS: [["IRON", "QUARTZ_SAND"]], IRON: [["IRON_ORE"], ["X1-A-H51"]], QUARTZ_SAND: [["EXPLOSIVES"]], IRON_ORE: [["EXPLOSIVES"], ["X1-A-B19"]] });

let read: MockInstance<typeof marketService.getSupplyChain>;
beforeEach(() => { read = vi.spyOn(marketService, "getSupplyChain").mockResolvedValue(FAB); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  return (next: React.ReactNode) => { view.rerender(<QueryClientProvider client={client}>{next}</QueryClientProvider>); };
}
const block = (good = "FAB_MATS") => <MadeFrom system="X1-A" good={good} pick={(g) => <span>{g}</span>} />;
const items = () => within(screen.getByRole("list", { name: "Inputs of FAB_MATS" })).getAllByRole("listitem").map((li) => li.firstElementChild?.textContent);

describe("Made from", () => {
  it("lists the inputs nested, each with the markets that make it, and raw goods said raw", async () => {
    mount(block());
    await screen.findByRole("list", { name: "Inputs of FAB_MATS" });
    expect(items()).toEqual(["IRONMade at H51", "IRON_ORERaw: mined, siphoned or bought · sold at B19", "QUARTZ_SANDRaw: mined, siphoned or bought"]);
    expect(screen.getByRole("link", { name: "H51" }).getAttribute("href")).toBe("#/system/X1-A/place/X1-A-H51");
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("X1-A", "FAB_MATS");
  });

  it("says a good nobody stored market makes, and that a repeated good's inputs stand above", async () => {
    read.mockResolvedValue(chain("MACHINERY", { MACHINERY: [["IRON"]], IRON: [["MACHINERY"]] }));
    mount(block("MACHINERY"));
    const list = await screen.findByRole("list", { name: "Inputs of MACHINERY" });
    expect(list.textContent).toBe("IRONNo stored market of X1-A makes itMACHINERYInputs listed above");
  });

  it("says where it is made is not stored, with no market stored", async () => {
    read.mockResolvedValue({ ...FAB, marketsStored: 0, goods: FAB.goods.map((g) => ({ ...g, exportedBy: [] })) });
    mount(block());
    await screen.findByText("Where it is made in X1-A is not stored yet.");
    expect(document.body.textContent).not.toContain("makes it");
    expect(items()[0]).toBe("IRON");
  });

  it("says Raw for a mined good, whatever input the game lists", async () => {
    read.mockResolvedValue(chain("IRON_ORE", { IRON_ORE: [["EXPLOSIVES"]] }));
    mount(block("IRON_ORE"));
    expect(await screen.findByText("Raw: mined, siphoned or bought")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("says a good no service knows is not known, and a real good with no use is raw", async () => {
    read.mockResolvedValue(chain("NOSUCHGOOD", { NOSUCHGOOD: [[]] }));
    mount(block("NOSUCHGOOD"));
    expect(await screen.findByText("NOSUCHGOOD is not a known good.")).toBeTruthy();
    expect(screen.queryByText(/Raw/)).toBeNull();
    cleanup();
    read.mockResolvedValue(chain("FUEL", { FUEL: [[]] }));
    mount(block("FUEL"));
    expect(await screen.findByText("Raw: mined, siphoned or bought")).toBeTruthy();
  });

  it("says of a frame, known from the ship art only, that its inputs are not known", async () => {
    read.mockResolvedValue(chain("FRAME_FRIGATE", { FRAME_FRIGATE: [[]] }));
    mount(block("FRAME_FRIGATE"));
    expect(await screen.findByText("Nothing is known about what FRAME_FRIGATE is made from.")).toBeTruthy();
    expect(screen.queryByText(/not a known good|Raw/)).toBeNull();
  });

  it("says not known yet, which is not raw", async () => {
    read.mockResolvedValue({ goodSymbol: "FAB_MATS", known: false, truncated: false, goods: [{ symbol: "FAB_MATS" }] });
    mount(block());
    expect(await screen.findByText("What it is made from is not known yet.")).toBeTruthy();
    expect(screen.queryByText(/Raw/)).toBeNull();
  });

  it("shows nothing while unanswered, and a failed read as its error with no list", async () => {
    read.mockReturnValue(new Promise(() => undefined));
    mount(block());
    expect(document.body.textContent).toBe("");
    cleanup();
    read.mockRejectedValue(new ApiError(503, "the store is unavailable"));
    mount(block());
    expect(await screen.findByText("the store is unavailable")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("names what it is used for in one line", async () => {
    read.mockResolvedValue({ ...FAB, usedFor: [{ symbol: "A" }, { symbol: "B" }] });
    mount(<UsedFor system="X1-A" good="FAB_MATS" pick={(g) => <span>{g}</span>} />);
    expect((await screen.findByText("A")).closest("p")?.textContent).toBe("A, B");
  });
});

describe("Market tool (meta#523)", () => {
  const goods = (...symbols: string[]) => symbols.map((symbol) => ({ symbol }));
  const market = { symbol: "X1-A-H51", exports: goods("IRON"), imports: goods("IRON_ORE"), exchange: goods("FUEL") } as unknown as Market;
  const tool = <MarketTool waypoint={{ symbol: "X1-A-H51", systemSymbol: "X1-A", traits: [] } as unknown as Waypoint} waypoints={[]} ships={[]} />;
  const open = async (name: RegExp) => {
    fireEvent.click(await screen.findByRole("button", { name }));
  };
  beforeEach(() => {
    vi.spyOn(navigationService, "getMarket").mockResolvedValue(market);
    read.mockImplementation((_system: string, good: string) =>
      Promise.resolve(
        good === "IRON"
          ? chain("IRON", { IRON: [["IRON_ORE"]], IRON_ORE: [[]] })
          : chain("IRON_ORE", { IRON_ORE: [["EXPLOSIVES"]] }, { usedFor: [{ symbol: "IRON" }, { symbol: "STEEL" }] }),
      ),
    );
  });

  it("says what an export is made here from and what an import is needed here to make, and picks a named good", async () => {
    mount(tool);
    await screen.findByRole("button", { name: /^Iron ore/ });
    expect(read).not.toHaveBeenCalled();
    await open(/^Iron(?! ore)/);
    const made = await screen.findByText(/Made here from/);
    expect(made.textContent).toBe("Made here from Iron ore");
    fireEvent.click(within(made).getByRole("button", { name: "Iron ore" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Iron ore" }));
    const needed = await screen.findByText(/Needed here to make/);
    // Only what this market exports: not STEEL.
    expect(needed.textContent).toBe("Needed here to make Iron");
    fireEvent.click(within(needed).getByRole("button", { name: "Iron" }));
    await screen.findByText(/Made here from/);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("says neither for an exchange good and reads nothing", async () => {
    mount(tool);
    await open(/^Fuel/);
    expect(screen.queryByText(/here from|here to make/)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
