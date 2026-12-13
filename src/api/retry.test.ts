import { describe, expect, it } from "vitest";
import { ApiError } from "./client";
import { retryOnce } from "./retry";

describe("retryOnce", () => {
  it("retries a failure once, then stops", () => {
    expect(retryOnce(0, new ApiError(502, "x"))).toBe(true);
    expect(retryOnce(1, new ApiError(502, "x"))).toBe(false);
    expect(retryOnce(0, new Error("network"))).toBe(true);
  });
  it("never retries a 503 (no copy yet, Retry-After): the next poll is the next ask", () => {
    expect(retryOnce(0, new ApiError(503, "no copy yet"))).toBe(false);
  });
});
