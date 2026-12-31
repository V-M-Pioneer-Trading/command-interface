import { describe, expect, it } from "vitest";
import { percentOf } from "./construction";

describe("percentOf", () => {
  it.each([[1160, 4000, 29], [57, 100, 57], [3999, 4000, 99], [4000, 4000, 100]])("%i of %i is %i", (fulfilled, required, percent) => {
    expect(percentOf([{ fulfilled, required }])).toBe(percent);
  });
});
