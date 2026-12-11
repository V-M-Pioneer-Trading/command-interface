import { describe, expect, it } from "vitest";
import { shortSymbol } from "./spaceTraders";

describe("shortSymbol", () => {
  it("drops the system prefix of a waypoint in that system", () => {
    expect(shortSymbol("X1-PZ26-A1", "X1-PZ26")).toBe("A1");
  });

  it("keeps the whole symbol of a waypoint in another system", () => {
    expect(shortSymbol("X1-AB12-A1", "X1-PZ26")).toBe("X1-AB12-A1");
  });
});
