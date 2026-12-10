import { describe, expect, it } from "vitest";
import { initials } from "./initials";

describe("initials", () => {
  it.each([
    ["Max Radomskyi", "max@example.com", "MR"],
    ["max radomskyi von something", undefined, "MR"],
    ["  Ada ", "ada@example.com", "A"],
    ["Madonna", null, "M"],
    ["", "zed@example.com", "Z"],
    [null, " zed@example.com", "Z"],
    [undefined, "", "OP"],
    ["   ", undefined, "OP"],
    [undefined, undefined, "OP"],
    ["Émile Zola", undefined, "ÉZ"],
  ] as const)("%j + %j -> %s", (name, email, expected) => {
    expect(initials(name, email)).toBe(expected);
  });
});
