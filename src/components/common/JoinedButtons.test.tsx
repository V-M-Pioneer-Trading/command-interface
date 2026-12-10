import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { JoinedButtons } from "./JoinedButtons";

const MODES = ["DRIFT", "CRUISE", "BURN"] as const;
type Mode = (typeof MODES)[number];

const pressed = () => screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true");

function Harness({ onChange }: { onChange?: (m: Mode) => void }) {
  const [value, setValue] = useState<Mode>("CRUISE");
  return (
    <JoinedButtons
      label="Mode"
      options={MODES}
      value={value}
      onChange={(m) => {
        setValue(m);
        onChange?.(m);
      }}
    />
  );
}

describe("JoinedButtons", () => {
  afterEach(cleanup);

  it("has exactly one chosen block, before and after a change", () => {
    render(<Harness />);
    expect(pressed().map((b) => b.textContent)).toEqual(["CRUISE"]);
    fireEvent.click(screen.getByRole("button", { name: "BURN" }));
    expect(pressed().map((b) => b.textContent)).toEqual(["BURN"]);
  });

  it("does not call onChange for the chosen block", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "CRUISE" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "DRIFT" }));
    expect(onChange).toHaveBeenCalledWith("DRIFT");
  });

  it("chooses nothing for a value outside the options", () => {
    render(<JoinedButtons label="Mode" options={MODES} value={undefined} onChange={() => undefined} />);
    expect(screen.queryAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true")).toHaveLength(0);
  });

  it("disabled: every block disabled, reason in title, chosen block still pressed", () => {
    render(<JoinedButtons label="Mode" options={MODES} value="BURN" onChange={() => undefined} disabled title="Sign in" />);
    for (const b of screen.getAllByRole("button")) expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("group", { name: "Mode" }).getAttribute("title")).toBe("Sign in");
    expect(pressed().map((b) => b.textContent)).toEqual(["BURN"]);
  });
});
