import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import { installMapSize, uninstallMapSize } from "./testing/mapSize";
import { installWorld, mountApp, type Seen } from "./testing/visitorWorld";

vi.mock("@clerk/clerk-react", () => ({
  useSignIn: () => ({ isLoaded: true, signIn: { firstFactorVerification: { status: "idle" } } }),
  useSignUp: () => ({ isLoaded: true, signUp: {}, setActive: () => undefined }),
  useUser: () => ({ user: null }),
}));

// The star takes its type from the known-systems read the app already makes (meta#591): no request of its own, for a visitor.

let seen: Seen[];
beforeEach(() => {
  installMapSize();
  seen = installWorld();
});
afterEach(() => {
  cleanup();
  uninstallMapSize();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const starHref = () => document.querySelector(".lcars-map__star")?.getAttribute("href");
const systemsReads = () => seen.filter((r) => r.path === "/api/navigation/v1/systems");
const settle = async () => { for (let i = 0; i < 4; i++) await act(() => new Promise((r) => setTimeout(r, 20))); };

describe("the star's type (meta#591)", () => {
  it("comes from the one systems read, on the system map and then on the Fly tool", async () => {
    window.location.hash = "#/system/X1-A";
    mountApp();
    await waitFor(() => { expect(starHref()).toBe("#star-ORANGE_STAR"); });
    // S-1 is docked: the Ship screen reads no systems list for it.
    await act(async () => { window.location.hash = "#/ship/S-1"; await Promise.resolve(); });
    await waitFor(() => { expect(document.querySelector(".lcars-fly .lcars-map__star")).not.toBeNull(); });
    await settle();
    expect(starHref()).toBe("#star-ORANGE_STAR");
    expect(systemsReads()).toHaveLength(1);
  });

  it("is neutral on a Ship screen opened directly, which asks for no list just for the star", async () => {
    window.location.hash = "#/ship/S-1";
    mountApp();
    await waitFor(() => { expect(starHref()).toBe("#star-UNKNOWN"); });
    await settle();
    expect(systemsReads()).toEqual([]);
  });
});
