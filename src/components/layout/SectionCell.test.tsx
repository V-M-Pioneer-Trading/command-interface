import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SectionCell } from "./SectionCell";

vi.mock("./Overview", () => ({ Overview: () => <div>overview section</div> }));
vi.mock("../fleet/FleetSection", () => ({ FleetSection: () => <div>fleet section</div> }));

describe("SectionCell", () => {
  afterEach(cleanup);

  it("shows Fleet for the fleet section", () => {
    render(<SectionCell current="fleet" />);
    expect(screen.getByText("fleet section")).toBeTruthy();
    expect(screen.queryByText("overview section")).toBeNull();
  });

  it.each(["overview", "galaxy", "autopilot", "routes", "trading", "contracts"] as const)("shows Overview for %s", (current) => {
    render(<SectionCell current={current} />);
    expect(screen.getByText("overview section")).toBeTruthy();
    expect(screen.queryByText("fleet section")).toBeNull();
  });
});
