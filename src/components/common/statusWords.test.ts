import { describe, expect, it } from "vitest";
import { statusWhere, statusWord } from "./statusWords";

describe("statusWords", () => {
  it("says every nav status in words", () => {
    expect(["DOCKED", "IN_ORBIT", "IN_TRANSIT"].map(statusWord)).toEqual(["docked", "in orbit", "in transit"]);
    expect(["DOCKED", "IN_ORBIT", "IN_TRANSIT"].map(statusWhere)).toEqual(["Docked at", "In orbit of", "Under way to"]);
  });

  it("reads a status it does not know as its own lower-case words", () => {
    expect(statusWord("IN_LIMBO")).toBe("in limbo");
    expect(statusWhere("IN_LIMBO")).toBe("in limbo");
  });
});
