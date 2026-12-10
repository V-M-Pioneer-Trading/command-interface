import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SectionMenu } from "./SectionMenu";

describe("SectionMenu", () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "#");
  });

  it("lists the seven sections in order with two-digit numbers", () => {
    render(<SectionMenu current="overview" />);
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["01Overview", "02Galaxy", "03Fleet", "04Autopilot", "05Routes", "06Trading", "07Contracts"]);
  });

  it("marks only the current section", () => {
    render(<SectionMenu current="overview" />);
    const current = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(current.map((b) => b.textContent)).toEqual(["01Overview"]);
  });

  it("marks Fleet, and only Fleet, when it is current", () => {
    render(<SectionMenu current="fleet" />);
    const current = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(current.map((b) => b.textContent)).toEqual(["03Fleet"]);
  });

  it("disables the four unbuilt entries, each with a reason; Overview, Fleet and Autopilot are enabled without one", () => {
    render(<SectionMenu current="overview" />);
    const buttons = screen.getAllByRole<HTMLButtonElement>("button");
    const disabled = buttons.filter((b) => b.disabled);
    expect(disabled).toHaveLength(4);
    for (const b of disabled) expect(b.title).toMatch(/not built yet/);
    const enabled = buttons.filter((b) => !b.disabled);
    expect(enabled.map((b) => b.textContent)).toEqual(["01Overview", "03Fleet", "04Autopilot"]);
    for (const b of enabled) expect(b.title).toBe("");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  // Enter and Space activation is the native button's own; jsdom does not synthesize it, so a click stands for it.
  it("a click on Fleet sets the hash", () => {
    render(<SectionMenu current="overview" />);
    fireEvent.click(screen.getByRole("button", { name: /Fleet/ }));
    expect(window.location.hash).toBe("#/fleet");
  });

  it("a click on Overview sets the hash", () => {
    render(<SectionMenu current="overview" />);
    fireEvent.click(screen.getByRole("button", { name: /Overview/ }));
    expect(window.location.hash).toBe("#/overview");
  });
});
