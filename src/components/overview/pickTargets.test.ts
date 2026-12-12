import { describe, expect, it } from "vitest";
import { NOTHING_PICKABLE, whyNotPickable } from "./pickTargets";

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
