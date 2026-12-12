import { describe, expect, it } from "vitest";
import { errorMessage } from "./client";

describe("errorMessage", () => {
  it("reads flat { error }, flat { message } and nested { error: { message } }", () => {
    expect(errorMessage({ error: "a" }, "S")).toBe("a");
    expect(errorMessage({ message: "b" }, "S")).toBe("b");
    expect(errorMessage({ error: { message: "c" } }, "S")).toBe("c");
  });

  it("prefers error over message, and skips an empty one", () => {
    expect(errorMessage({ error: "a", message: "b" }, "S")).toBe("a");
    expect(errorMessage({ error: "", message: "b" }, "S")).toBe("b");
  });

  it("falls back to statusText for anything that is not an object with a usable message", () => {
    for (const body of [null, undefined, ["x"], 42, {}, { error: null }, { error: {} }, { error: 5 }]) {
      expect(errorMessage(body, "Teapot")).toBe("Teapot");
    }
  });

  it("reads a ProblemDetail detail, below error and message, ignoring title", () => {
    expect(errorMessage({ type: "x", title: "T", status: 404, detail: "gone" }, "S")).toBe("gone");
    expect(errorMessage({ error: "a", detail: "d" }, "S")).toBe("a");
    expect(errorMessage({ message: "b", detail: "d" }, "S")).toBe("b");
    expect(errorMessage({ detail: "", title: "T" }, "S")).toBe("S");
  });

  it("uses a plain-text body trimmed, and statusText when it is blank", () => {
    expect(errorMessage("upstream down", "S")).toBe("upstream down");
    expect(errorMessage("  x  ", "S")).toBe("x");
    expect(errorMessage("", "S")).toBe("S");
    expect(errorMessage("   ", "S")).toBe("S");
  });

  it("cuts a plain-text body at 500 characters", () => {
    const body = "a".repeat(499) + "bc";
    expect(errorMessage(body, "S")).toBe(body.slice(0, 500));
    expect(errorMessage(body, "S")).toHaveLength(500);
  });
});
