import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { JoinedButtons, JoinedToggles } from "./JoinedButtons";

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

  it("calls onChange for the chosen block too when reclickable, and still for the others", () => {
    const onChange = vi.fn();
    render(<JoinedButtons label="Mode" options={MODES} value="CRUISE" onChange={onChange} reclickable />);
    fireEvent.click(screen.getByRole("button", { name: "CRUISE" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("CRUISE");
    fireEvent.click(screen.getByRole("button", { name: "BURN" }));
    expect(onChange).toHaveBeenLastCalledWith("BURN");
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

describe("JoinedButtons labelOf", () => {
  afterEach(cleanup);

  it("changes the text, not the value, the pressed state or onChange", () => {
    const onChange = vi.fn();
    render(
      <JoinedButtons
        label="Mode"
        options={MODES}
        value="CRUISE"
        onChange={onChange}
        labelOf={(m) => `mode ${m.toLowerCase()}`}
      />,
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["mode drift", "mode cruise", "mode burn"]);
    expect(pressed().map((b) => b.textContent)).toEqual(["mode cruise"]);
    fireEvent.click(screen.getByRole("button", { name: "mode cruise" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "mode burn" }));
    expect(onChange).toHaveBeenCalledWith("BURN");
  });
});

describe("JoinedToggles", () => {
  afterEach(cleanup);

  function Toggles({ onToggle }: { onToggle?: (k: string) => void }) {
    const [on, setOn] = useState<Record<string, boolean>>({ b: true });
    return (
      <JoinedToggles
        label="Panels"
        items={["a", "b", "c"].map((key) => ({ key, label: key.toUpperCase(), pressed: Boolean(on[key]) }))}
        onToggle={(key) => {
          setOn((prev) => ({ ...prev, [key]: !prev[key] }));
          onToggle?.(key);
        }}
      />
    );
  }

  it("is a group of buttons whose pressed state follows the items", () => {
    render(<Toggles />);
    expect(screen.getByRole("group", { name: "Panels" })).toBeTruthy();
    expect(pressed().map((b) => b.textContent)).toEqual(["B"]);
  });

  it("lets several blocks be pressed at once, and a second click unpresses", () => {
    const onToggle = vi.fn();
    render(<Toggles onToggle={onToggle} />);
    fireEvent.click(screen.getByRole("button", { name: "A" }));
    fireEvent.click(screen.getByRole("button", { name: "C" }));
    expect(pressed().map((b) => b.textContent)).toEqual(["A", "B", "C"]);
    fireEvent.click(screen.getByRole("button", { name: "B" }));
    expect(pressed().map((b) => b.textContent)).toEqual(["A", "C"]);
    expect(onToggle.mock.calls).toEqual([["a"], ["c"], ["b"]]);
  });
});
