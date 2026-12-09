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

  it("disables the six unbuilt entries, each with a reason", () => {
    render(<SectionMenu current="overview" />);
    const buttons = screen.getAllByRole<HTMLButtonElement>("button");
    const disabled = buttons.filter((b) => b.disabled);
    expect(disabled).toHaveLength(6);
    for (const b of disabled) expect(b.title).toMatch(/not built yet/);
    expect(buttons.find((b) => !b.disabled)?.textContent).toBe("01Overview");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("a click on Overview sets the hash", () => {
    render(<SectionMenu current="overview" />);
    fireEvent.click(screen.getByRole("button", { name: /Overview/ }));
    expect(window.location.hash).toBe("#/overview");
  });
});
