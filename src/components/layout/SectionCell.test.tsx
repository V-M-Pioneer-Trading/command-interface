import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { Route } from "../../routing/route";
import { SectionCell } from "./SectionCell";

vi.mock("./Overview", () => ({ Overview: () => <div>overview section</div> }));
vi.mock("../fleet/FleetSection", () => ({ FleetSection: () => <div>fleet section</div> }));

const section = (s: Extract<Route, { kind: "section" }>["section"]): Route => ({ kind: "section", section: s });

describe("SectionCell", () => {
  afterEach(cleanup);

  it("shows Fleet for the fleet section", () => {
    render(<SectionCell route={section("fleet")} />);
    expect(screen.getByText("fleet section")).toBeTruthy();
    expect(screen.queryByText("overview section")).toBeNull();
  });

  it.each(["overview", "galaxy", "autopilot", "routes", "trading", "contracts"] as const)("shows Overview for %s", (s) => {
    render(<SectionCell route={section(s)} />);
    expect(screen.getByText("overview section")).toBeTruthy();
    expect(screen.queryByText("fleet section")).toBeNull();
  });
});
