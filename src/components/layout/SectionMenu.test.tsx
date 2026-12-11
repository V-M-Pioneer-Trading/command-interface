import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SectionMenu } from "./SectionMenu";
import menuCss from "./SectionMenu.css?raw";
import themeCss from "../../styles/theme.css?raw";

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

  it("disables the three unbuilt entries, each with a reason; Overview, Fleet, Autopilot and Contracts are enabled without one", () => {
    render(<SectionMenu current="overview" />);
    const buttons = screen.getAllByRole<HTMLButtonElement>("button");
    const disabled = buttons.filter((b) => b.disabled);
    expect(disabled).toHaveLength(3);
    for (const b of disabled) expect(b.title).toMatch(/not built yet/);
    const enabled = buttons.filter((b) => !b.disabled);
    expect(enabled.map((b) => b.textContent)).toEqual(["01Overview", "03Fleet", "04Autopilot", "07Contracts"]);
    for (const b of enabled) expect(b.title).toBe("");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("marks Contracts, and only Contracts, when it is current", () => {
    render(<SectionMenu current="contracts" />);
    const current = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(current.map((b) => b.textContent)).toEqual(["07Contracts"]);
  });

  it("draws the running count beside Contracts only above 0, and names it in words", () => {
    render(<SectionMenu current="overview" runningContracts={3} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "01Overview", "02Galaxy", "03Fleet", "04Autopilot", "05Routes", "06Trading", "07Contracts3",
    ]);
    expect(screen.getByRole("button", { name: "Contracts, 3 running" })).toBeTruthy();
  });

  it.each([0, null])("draws no count for %s: an unknown is not a 0", (count) => {
    render(<SectionMenu current="overview" runningContracts={count} />);
    expect(screen.getByRole("button", { name: /Contracts/ }).textContent).toBe("07Contracts");
    expect(screen.queryByRole("button", { name: /running/ })).toBeNull();
  });

  it("a click on Contracts sets the hash", () => {
    render(<SectionMenu current="overview" />);
    fireEvent.click(screen.getByRole("button", { name: /Contracts/ }));
    expect(window.location.hash).toBe("#/contracts");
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
  // vitest turns a plain CSS import into an empty module, so the stylesheet goes into the document as text (Panel.test.tsx reads it the same way).
  it("draws every block as a 44px rectangle: no corner is rounded (spec 'The frame')", () => {
    const style = document.createElement("style");
    style.textContent = menuCss;
    document.head.append(style);
    try {
      render(<SectionMenu current="overview" />);
      const blocks = screen.getAllByRole("button");
      expect(blocks).toHaveLength(7);
      for (const b of blocks) {
        const cs = getComputedStyle(b);
        expect(cs.height, b.textContent).toBe("44px");
        // jsdom keeps the shorthand and reads its longhands as 0, so the shorthand is the one to check.
        expect(cs.borderRadius, `${b.textContent} border-radius`).toMatch(/^(0(px)?\s*)*$/);
      }
    } finally {
      style.remove();
    }
  });

  // jsdom does not resolve var(), so each colour is followed by hand: a value naming a token is looked up in theme.css,
  // and a token with no hex there throws, so the check cannot pass on an unresolved var().
  it("draws each block, label and number as the mock does (meta#243)", () => {
    const style = document.createElement("style");
    style.textContent = `${themeCss}\n${menuCss}`;
    document.head.append(style);
    const token = (value: string): string => {
      const name = /^var\((--[\w-]+)\)$/.exec(value.trim())?.[1];
      if (!name) return value.trim().toLowerCase();
      const hex = new RegExp(`${name}:\\s*(#[0-9a-f]{6})\\s*;`, "i").exec(themeCss)?.[1];
      if (!hex) throw new Error(`no hex for ${name}`);
      return hex.toLowerCase();
    };
    try {
      render(<SectionMenu current="overview" />);
      // Overview is the current block (light), so its fill is the current-block background, not --block-color.
      const fills = ["#f5f6fa", "#cc88ff", "#7788ff", "#ff9966", "#ffbb88", "#cc88ff", "#7788ff"];
      screen.getAllByRole<HTMLButtonElement>("button").forEach((b, i) => {
        const name = b.textContent;
        const cs = getComputedStyle(b);
        expect(b.disabled, `${name} disabled`).toBe(i === 1 || i === 4 || i === 5);
        expect(cs.color, `${name} text`).toBe(b.disabled ? "var(--lcars-text-dim)" : "var(--lcars-text-on-light)");
        expect(cs.gap, `${name} gap`).toBe("0.5rem");
        const bg = cs.getPropertyValue("background");
        // A disabled block is its --block-color at 35% over black (checked below through --block-color).
        if (b.disabled) expect(bg, `${name} disabled fill`).toMatch(/^color-mix\(in srgb, var\(--block-color\) 35%/);
        else expect(token(bg === "var(--block-color)" ? cs.getPropertyValue("--block-color") : bg), `${name} fill`).toBe(fills[i]);
        if (i !== 0) expect(token(cs.getPropertyValue("--block-color")), `${name} --block-color`).toBe(fills[i]);
        expect(cs.fontSize, `${name} label size`).toBe("13px");
        expect(cs.fontWeight, `${name} label weight`).toBe("700");
        expect(cs.padding, `${name} padding`).toBe("0px 10px 4px");
        // jsdom resolves the em: 0.05em of 13px.
        expect(cs.letterSpacing, `${name} letter-spacing`).toBe("0.65px");
        const numberEl = b.querySelector(".lcars-menu__number");
        if (!numberEl) throw new Error(`${name} has no number`);
        const number = getComputedStyle(numberEl);
        expect(number.fontSize, `${name} number size`).toBe("11px");
        expect(number.fontWeight, `${name} number weight`).toBe("600");
      });
    } finally {
      style.remove();
    }
  });
});
