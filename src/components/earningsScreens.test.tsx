import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OperatorContext, type Operator } from "../context/OperatorContext";
import { AlertProvider } from "../context/AlertProvider";
import { agentService, type FleetEarnings } from "../api/agentService";
import { automationService } from "../api/automationService";
import { queryKeys } from "../hooks/queryKeys";
import { fleetEarnings } from "../testing/earnings";
import { AutopilotButton } from "./autopilot/AutopilotButton";
import { StatusTab } from "./autopilot/StatusTab";
import { formatTime } from "./autopilot/timeLabels";
import { MapStrip } from "./overview/MapStrip";

// The menu, the Overview strip and the Status tab read one earnings entry (meta#477).

const operator: Operator = {
  isLoaded: true,
  isSignedIn: false,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve(null),
  can: () => false,
};
const SINCE = `counting since ${formatTime("2026-12-29T09:05:00Z")}`;
const n = (v: number) => v.toLocaleString();

let client: QueryClient;
const mount = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={operator}>
          <AutopilotButton />
          <MapStrip symbol="X1-A" counts={null} panelHidden={false} onTogglePanel={() => undefined} />
          <StatusTab />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
};
const settle = async () => {
  for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 10)));
};
const strip = () => screen.getByRole("group", { name: "Status" });
const top = () => {
  const el = document.querySelector<HTMLElement>(".lcars-autopilot-status__top");
  if (!el) throw new Error("no top line");
  return el;
};
const openMenu = () => { fireEvent.click(screen.getByRole("button", { name: /^Autopilot/ })); };
const menuEarnings = () => screen.getByText("Earnings", { selector: "dt" }).nextElementSibling?.textContent;
const stripEarnings = () => strip().querySelector(".lcars-overview-strip__value")?.textContent;
const statusEarnings = () => top().querySelector("b")?.textContent;
const fact = (name: string) => within(top()).queryByText(name)?.parentElement?.querySelector("b")?.textContent;
const menu = () => {
  const el = screen.getByText("Earnings", { selector: "dt" }).parentElement;
  if (!el) throw new Error("no menu");
  return el;
};
const count = (text: string, el: HTMLElement) => el.textContent.split(text).length - 1;

let read: MockInstance<typeof agentService.getFleetEarnings>;
beforeEach(() => {
  vi.spyOn(automationService, "getStatus").mockResolvedValue({ mode: null, status: "disarmed" });
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue({ anomalies: [], events: [] });
  vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
  vi.spyOn(agentService, "getShips").mockResolvedValue([]);
  read = vi.spyOn(agentService, "getFleetEarnings");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open(data: FleetEarnings) {
  read.mockResolvedValue(data);
  mount();
  openMenu();
  await settle();
}

describe("cr/h on the menu, the strip and Status", () => {
  it("is the same number from one cache entry", async () => {
    await open(fleetEarnings([[true, 1234], [true, 100]]));
    const shown = `${n(1234)} cr/h`;
    expect([menuEarnings(), stripEarnings(), statusEarnings()]).toEqual([shown, shown, shown]);
    expect(client.getQueryCache().findAll({ queryKey: queryKeys.earnings() })).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(strip().textContent).toContain(`Average over 2 h: ${n(667)} cr/h`);
    expect(top().textContent).toContain(`Average over 2 h: ${n(667)} cr/h`);
  });

  it.each([
    ["covered, nothing earned", fleetEarnings([[true, 0]]), "0 cr/h", null],
    ["not covered, with money", fleetEarnings([[false, 700]]), "700 cr/h", SINCE],
    ["not covered, without money", fleetEarnings([[false, 0]]), "—", SINCE],
    ["no ledger", fleetEarnings([[false, null]], {}, null), "—", "nothing counted yet"],
  ])("%s", async (_name, data, shown, note) => {
    await open(data);
    expect([menuEarnings(), stripEarnings(), statusEarnings()]).toEqual([shown, shown, shown]);
    for (const place of [strip(), top()]) expect(count(note ?? "counting since", place)).toBe(note === null ? 0 : 1);
    expect(count(note ?? "counting since", menu())).toBe(note === null ? 0 : 1);
  });

  it("is a dash while the read is unanswered", async () => {
    read.mockReturnValue(new Promise(() => undefined));
    mount();
    openMenu();
    await settle();
    expect([menuEarnings(), stripEarnings(), statusEarnings()]).toEqual(["—", "—", "—"]);
    expect(document.body.textContent).not.toContain("counting since");
    expect([fact("Investments, 24 h"), fact("Unexplained, 24 h")]).toEqual(["—", undefined]);
  });

  it("is a dash after a failed refetch, investments and unexplained included", async () => {
    await open(fleetEarnings([[true, 500]], { investment: -90, unexplained: 7 }));
    expect([fact("Investments, 24 h"), fact("Unexplained, 24 h")]).toEqual(["-90 cr", "7 cr"]);
    read.mockRejectedValue(new Error("503"));
    await act(() => client.refetchQueries({ queryKey: queryKeys.earnings() }));
    await settle();
    expect([menuEarnings(), stripEarnings(), statusEarnings()]).toEqual(["—", "—", "—"]);
    expect([fact("Investments, 24 h"), fact("Unexplained, 24 h")]).toEqual(["—", undefined]);
    expect(top().querySelector("svg")).toBeNull();
  });
});

describe("investments and unexplained on Status", () => {
  it("stand beside cr/h, never inside it, and are on Status only", async () => {
    await open(fleetEarnings([[true, 500]], { investment: -120_000, unexplained: -45 }));
    expect(statusEarnings()).toBe("500 cr/h");
    expect([fact("Investments, 24 h"), fact("Unexplained, 24 h")]).toEqual([`${n(-120_000)} cr`, "-45 cr"]);
    expect(strip().textContent).not.toMatch(/Investments|Unexplained/);
    expect(menu().textContent).not.toMatch(/Investments|Unexplained/);
  });

  it.each([
    ["a covered window with none", fleetEarnings([[true, 5]]), "0 cr"],
    ["an uncovered window with none", fleetEarnings([[false, 5]]), "—"],
    ["no ledger", fleetEarnings([[false, null]], {}, null), "—"],
  ])("%s", async (_name, data, investments) => {
    await open(data);
    expect([fact("Investments, 24 h"), fact("Unexplained, 24 h")]).toEqual([investments, undefined]);
  });

  it("draws the chart with a gap for an uncovered hour that has money", async () => {
    await open(fleetEarnings([[true, 10], [false, 999], [true, 30]]));
    const cells = [...top().querySelectorAll("details tbody td:last-child")].map((c) => c.textContent);
    expect(cells).toEqual(["30", "—", "10"]);
  });
});
