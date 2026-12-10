import { describe, expect, it, vi } from "vitest";
import { pressAttributes } from "./pressKeys";

describe("pressAttributes", () => {
  const event = (key: string) => ({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() });

  it("makes a labelled, focusable button that reports whether it is picked", () => {
    const attrs = pressAttributes(vi.fn(), "S-1 · docked", true);
    expect(attrs).toMatchObject({ role: "button", tabIndex: 0, "aria-label": "S-1 · docked", "aria-pressed": true });
  });

  it("presses on a click (without bubbling) and on Enter and Space, not on other keys", () => {
    const press = vi.fn();
    const attrs = pressAttributes(press, "x", false);
    const click = { stopPropagation: vi.fn() };
    attrs.onClick(click);
    attrs.onKeyDown(event("Enter"));
    attrs.onKeyDown(event(" "));
    attrs.onKeyDown(event("a"));
    expect(click.stopPropagation).toHaveBeenCalledOnce();
    expect(press).toHaveBeenCalledTimes(3);
  });
});
