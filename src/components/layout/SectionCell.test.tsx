import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { Route } from "../../routing/route";
import { SectionCell } from "./SectionCell";

vi.mock("../overview/OverviewSection", () => ({ OverviewSection: () => <div>overview section</div> }));
vi.mock("../autopilot/AutopilotSection", () => ({
  AutopilotSection: ({ tab }: { tab: string }) => <div>autopilot section {tab}</div>,
}));
vi.mock("../contracts/ContractsSection", () => ({ ContractsSection: () => <div>contracts section</div> }));
vi.mock("../fleet/FleetSection", () => ({ FleetSection: ({ waypoint }: { waypoint?: string }) => <div>fleet section {waypoint}</div> }));
vi.mock("../ship/ShipSection", () => ({ ShipSection: ({ symbol }: { symbol: string }) => <div>ship section {symbol}</div> }));
vi.mock("../shipyard/ShipyardSection", () => ({
  ShipyardSection: ({ symbol }: { symbol: string }) => <div>shipyard section {symbol}</div>,
}));
vi.mock("../system/SystemSection", () => ({ SystemSection: ({ symbol }: { symbol: string }) => <div>system section {symbol}</div> }));

const section = (s: Extract<Route, { kind: "section" }>["section"]): Route => ({ kind: "section", section: s });

describe("SectionCell", () => {
  afterEach(cleanup);

  it("shows Fleet for the fleet section", () => {
    render(<SectionCell route={section("fleet")} />);
    expect(screen.getByText("fleet section")).toBeTruthy();
    expect(screen.queryByText("overview section")).toBeNull();
  });

  it("shows Contracts for the contracts section", () => {
    render(<SectionCell route={section("contracts")} />);
    expect(screen.getByText("contracts section")).toBeTruthy();
    expect(screen.queryByText("overview section")).toBeNull();
  });

  it("shows the Ship screen for a ship and the System map for a system, each with its symbol", () => {
    render(<SectionCell route={{ kind: "ship", symbol: "S-1" }} />);
    expect(screen.getByText("ship section S-1")).toBeTruthy();
    cleanup();
    render(<SectionCell route={{ kind: "system", symbol: "X1-PZ26" }} />);
    expect(screen.getByText("system section X1-PZ26")).toBeTruthy();
    expect(screen.queryByText("overview section")).toBeNull();
  });

  it("shows the Fleet section at one waypoint for a fleet route", () => {
    render(<SectionCell route={{ kind: "fleet", waypoint: "X1-PZ26-A1" }} />);
    expect(screen.getByText("fleet section X1-PZ26-A1")).toBeTruthy();
  });

  it("shows the Shipyard section for a shipyard, with its waypoint symbol", () => {
    render(<SectionCell route={{ kind: "shipyard", symbol: "X1-PZ26-C41" }} />);
    expect(screen.getByText("shipyard section X1-PZ26-C41")).toBeTruthy();
    expect(screen.queryByText("overview section")).toBeNull();
  });

  it.each(["status", "knobs", "model", "log"] as const)("shows the Autopilot section on the %s tab", (tab) => {
    render(<SectionCell route={{ kind: "autopilot", tab }} />);
    expect(screen.getByText(`autopilot section ${tab}`)).toBeTruthy();
    expect(screen.queryByText("overview section")).toBeNull();
  });

  it.each(["overview", "galaxy", "routes", "trading"] as const)("shows Overview for %s", (s) => {
    render(<SectionCell route={section(s)} />);
    expect(screen.getByText("overview section")).toBeTruthy();
    expect(screen.queryByText("fleet section")).toBeNull();
  });
});
