import { describe, expect, it } from "vitest";
import { NOTHING_PICKABLE, galaxyPickable, whyNotPickable } from "./pickTargets";

const pickable = { ships: new Set(["S-1"]), waypoints: new Set(["X1-A-A1"]) };

describe("whyNotPickable", () => {
  it("says nothing for a ship or a waypoint of the shown system", () => {
    expect(whyNotPickable({ kind: "ship", symbol: "S-1" }, pickable)).toBeNull();
    expect(whyNotPickable({ kind: "waypoint", symbol: "X1-A-A1" }, pickable)).toBeNull();
  });

  it("says why for a ship or a waypoint the map does not show, and keeps a ship's symbol apart from a waypoint's", () => {
    expect(whyNotPickable({ kind: "ship", symbol: "S-9" }, pickable)).toBe("S-9 is not in the system the map shows");
    expect(whyNotPickable({ kind: "waypoint", symbol: "S-1" }, pickable)).not.toBeNull();
    expect(whyNotPickable({ kind: "ship", symbol: "S-1" }, NOTHING_PICKABLE)).not.toBeNull();
  });
});

describe("galaxyPickable", () => {
  const systemOf = (t: { kind: string; symbol: string }) => (t.kind === "ship" ? (t.symbol === "S-1" ? "X1-A" : "X1-B") : t.symbol.split("-").slice(0, 2).join("-"));
  const rows = galaxyPickable(systemOf, (s) => s === "X1-A");

  it("opens the system of a ship or a waypoint when that system can be opened", () => {
    expect(whyNotPickable({ kind: "ship", symbol: "S-1" }, rows)).toBeNull();
    expect(whyNotPickable({ kind: "waypoint", symbol: "X1-A-A1" }, rows)).toBeNull();
  });

  it("says the system is not charted yet for a row whose system cannot be opened", () => {
    expect(whyNotPickable({ kind: "ship", symbol: "S-2" }, rows)).toBe("X1-B is not charted yet");
    expect(whyNotPickable({ kind: "waypoint", symbol: "X1-B-C3" }, rows)).toBe("X1-B is not charted yet");
  });
});
