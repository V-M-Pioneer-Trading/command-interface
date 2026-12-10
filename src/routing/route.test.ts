import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { BUILT_SECTIONS, SECTIONS, navigate, normalizeHash, parseHash, shipHref, useRoute } from "./route";

describe("parseHash", () => {
  it.each([
    ["#/overview", "overview"],
    ["#/galaxy", "galaxy"],
    ["#/fleet", "fleet"],
    ["#/fleet/x", "fleet"],
    ["#/ship/AGENT-1", "overview"],
    ["#/autopilot", "autopilot"],
    ["#/autopilot/knobs", "autopilot"],
    ["#/routes", "routes"],
    ["#/trading", "trading"],
    ["#/contracts", "contracts"],
    ["", "overview"],
    ["#", "overview"],
    ["#/", "overview"],
    ["#/nowhere", "overview"],
    ["#/fleetx", "overview"],
    ["#overview", "overview"],
    ["#/FLEET", "overview"],
  ])("%j → %s", (hash, section) => {
    expect(parseHash(hash)).toBe(section);
  });

  it("knows the seven menu sections", () => {
    expect(SECTIONS).toHaveLength(7);
  });
});

describe("useRoute", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "#");
  });

  it("follows the hash, in both directions", async () => {
    window.history.replaceState(null, "", "#/overview");
    const { result } = renderHook(() => useRoute());
    expect(result.current).toBe("overview");

    act(() => { navigate("fleet"); });
    await waitFor(() => { expect(result.current).toBe("fleet"); });

    act(() => { navigate("trading"); });
    await waitFor(() => { expect(result.current).toBe("trading"); });

    act(() => { window.history.back(); });
    await waitFor(() => { expect(result.current).toBe("fleet"); });
    act(() => { window.history.forward(); });
    await waitFor(() => { expect(result.current).toBe("trading"); });
  });

  it("shows overview for an unknown hash and leaves the hash alone", async () => {
    const { result } = renderHook(() => useRoute());
    act(() => { window.location.hash = "#/nowhere"; });
    await waitFor(() => { expect(window.location.hash).toBe("#/nowhere"); });
    expect(result.current).toBe("overview");
  });
});

describe("normalizeHash", () => {
  it("replaces an empty hash with #/overview, keeping path and query", () => {
    window.history.replaceState(null, "", "/some/path?__clerk=1");
    const before = window.history.length;
    normalizeHash();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/some/path?__clerk=1#/overview");
    expect(window.history.length).toBe(before);
  });

  it("leaves an existing hash alone", () => {
    window.history.replaceState(null, "", "#/fleet");
    normalizeHash();
    expect(window.location.hash).toBe("#/fleet");
  });
});

describe("shipHref", () => {
  it("links to the ship's own hash", () => {
    expect(shipHref("AGENT-1")).toBe("#/ship/AGENT-1");
  });

  it("encodes the symbol, so a symbol cannot break out of the route", () => {
    expect(shipHref("A/B #1")).toBe("#/ship/A%2FB%20%231");
  });
});

describe("BUILT_SECTIONS", () => {
  it("holds Overview and Fleet", () => {
    expect(BUILT_SECTIONS).toEqual(["overview", "fleet"]);
  });
});
