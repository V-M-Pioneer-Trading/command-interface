import { describe, expect, it } from "vitest";
import { conditionWords } from "./conditionWords";

describe("conditionWords", () => {
  it("a whole percent, rounded", () => {
    expect(conditionWords(1)).toBe("100%");
    expect(conditionWords(0.875)).toBe("88%");
    expect(conditionWords(0)).toBe("0%");
  });
  it("unknown when absent or not a number, never NaN", () => {
    expect(conditionWords(undefined)).toBe("unknown");
    expect(conditionWords(null)).toBe("unknown");
    expect(conditionWords(Number.NaN)).toBe("unknown");
  });
});
