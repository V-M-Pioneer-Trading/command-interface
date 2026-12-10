import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BandMenu } from "./BandMenu";

function Two() {
  return (
    <>
      <BandMenu trigger="Alpha" triggerClassName="a">
        {(close) => (
          <div>
            <span>alpha body</span>
            <button type="button" onClick={close}>done</button>
          </div>
        )}
      </BandMenu>
      <BandMenu trigger="Beta">{() => <span>beta body</span>}</BandMenu>
      <button type="button">elsewhere</button>
    </>
  );
}

const alpha = () => screen.getByRole("button", { name: "Alpha" });
const beta = () => screen.getByRole("button", { name: "Beta" });

describe("BandMenu", () => {
  afterEach(cleanup);

  it("is a disclosure: aria-expanded and aria-controls, no menu role, body mounted only while open", () => {
    render(<Two />);
    expect(alpha().getAttribute("aria-expanded")).toBe("false");
    expect(alpha().hasAttribute("aria-haspopup")).toBe(false);
    expect(screen.queryByText("alpha body")).toBeNull();

    fireEvent.click(alpha());
    expect(alpha().getAttribute("aria-expanded")).toBe("true");
    const body = screen.getByText("alpha body").parentElement;
    expect(body?.closest("[id]")?.id).toBe(alpha().getAttribute("aria-controls"));
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.click(alpha());
    expect(alpha().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("alpha body")).toBeNull();
  });

  it("opening one menu closes the other, with plain clicks", () => {
    render(<Two />);
    fireEvent.click(alpha());
    fireEvent.click(beta());
    expect(alpha().getAttribute("aria-expanded")).toBe("false");
    expect(beta().getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByText("alpha body")).toBeNull();
    expect(screen.getByText("beta body")).toBeTruthy();
  });

  it("Escape closes and puts focus back on the trigger", () => {
    render(<Two />);
    fireEvent.click(alpha());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(alpha().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(alpha());
  });

  it("Escape does nothing once something else handled it", () => {
    render(<Two />);
    // Registered before the menu opens, so it runs first, as a dialog's own Escape handler would.
    const handled = (e: KeyboardEvent) => { e.preventDefault(); };
    document.addEventListener("keydown", handled);
    fireEvent.click(alpha());
    fireEvent.keyDown(document, { key: "Escape" });
    document.removeEventListener("keydown", handled);
    expect(alpha().getAttribute("aria-expanded")).toBe("true");
  });

  it("a press outside closes without moving focus; a press inside does not close", () => {
    render(<Two />);
    fireEvent.click(alpha());
    fireEvent.pointerDown(screen.getByText("alpha body"));
    expect(alpha().getAttribute("aria-expanded")).toBe("true");

    const elsewhere = screen.getByRole("button", { name: "elsewhere" });
    elsewhere.focus();
    fireEvent.pointerDown(elsewhere);
    expect(alpha().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(elsewhere);
  });

  it("close() from the body closes and focuses the trigger", () => {
    render(<Two />);
    fireEvent.click(alpha());
    fireEvent.click(screen.getByRole("button", { name: "done" }));
    expect(alpha().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(alpha());
  });
});
