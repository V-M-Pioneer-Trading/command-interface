import { describe, expect, it } from "vitest";
import vendoredSpec from "../../../openapi/automation-service.json";
import { ANOMALY_TYPES, anomalySentence, anomalyTitle, deliveryWords, type AnomalyType } from "./anomalyWording";

// What automation-service writes into `detail` for each type (`anomaly.ts`, `scheduler.ts`, `autopilotLifecycle.ts`). A new
// type needs its row here, which the type of this table enforces, and then a title and a sentence, which the tests below enforce.
const FIXTURE: Record<AnomalyType, { detail: Record<string, unknown>; sentence: string }> = {
  ship_idle: {
    detail: { shipSymbol: "S-1", idleMinutes: 31.6, thresholdMinutes: 20, phase: "mining", waitingUntil: null },
    sentence: "Idle for 32 min (limit 20)",
  },
  earnings_stalled: {
    detail: { reasons: ["no_earnings"], status: "armed", windowMinutes: 60, lastEarnedAt: null, enteredStateAt: "2026-12-10T09:00:00Z" },
    sentence: "Nothing sold in the last 60 min",
  },
  consecutive_failures: { detail: { shipSymbol: "S-1", failureCount: 5, limit: 3 }, sentence: "5 failures in a row (limit 3)" },
  error_rate: {
    detail: { rate: 0.456, threshold: 0.3, windowMinutes: 30, totalEvents: 90, errorEvents: 41 },
    sentence: "46% of 90 events failed in the last 30 min",
  },
  market_stale: {
    detail: { market: "X1-A-M5", staleMinutes: 130.2, lastRefreshedAt: "2026-12-10T08:00:00Z", thresholdMinutes: 60 },
    sentence: "Prices not read in person for 130 min",
  },
  repeated_denied: {
    detail: { shipSymbol: "S-1", source: "mining", request: "denied", consecutiveFailures: 10 },
    sentence: "10 identical denials in a row",
  },
  trade_unclear: {
    detail: { shipSymbol: "S-1", tradeSymbol: "IRON", action: "buy", units: 20, unitPrice: 5, contractId: "c1" },
    sentence: "At the time limit it was still unknown whether the purchase of 20 IRON by S-1 happened. Check the ship; if you hold it, hand it back.",
  },
  ship_condition_low: {
    detail: { shipSymbol: "S-1", part: "engine", conditionPercent: 41, thresholdPercent: 50 },
    sentence: "Engine at 41 % on S-1 (limit 50 %)",
  },
  construction_leftover: {
    detail: { shipSymbol: "S-1", waypoint: "X1-A-I1", tradeSymbol: "IRON_ORE", units: 40, reason: "pinned" },
    sentence: "S-1 left the construction site X1-A-I1 with 40 IRON_ORE aboard: it is pinned to other work. It is in manual control: sell, jettison or keep the goods, then give the ship back.",
  },
  refuel_refused: {
    detail: { shipSymbol: "S-1", waypoint: "X1-A-M5" },
    sentence: "The game refused fuel for S-1 at X1-A-M5 and it cannot fly on. Refuel or move it, then hand it back.",
  },
  copy_difference: {
    detail: { kind: "ship", subject: "S-1", fields: ["cargo", "fuel"], differenceId: 7 },
    sentence: "Ship S-1: cargo, fuel differed from the game; the stored copy now holds the game's values.",
  },
  autopilot_resumed_in_shadow: {
    detail: {
      message: "autopilot resumed in shadow after restart",
      was: { status: "armed", mode: "live" },
      now: { status: "armed", mode: "shadow" },
      lastWrittenBy: "operator",
      lastWrittenAt: "2026-12-10T09:00:00Z",
      actor: "restart",
    },
    sentence: "Was armed (live) before the restart; now armed (shadow).",
  },
};

interface Spec {
  components?: { schemas?: Record<string, { enum?: unknown; properties?: Record<string, { $ref?: string }> } | undefined> };
}

/**
 * Every anomaly type automation-service emits: `AnomalyType` in its spec, reached through the `$ref` of `Anomaly.type`.
 * This is deliberately not `ANOMALY_TYPES`: comparing the wording table with itself could never fail. The vendored spec
 * changes only when automation-service extends its union, which it must do before it can emit a new type. Fails closed:
 * no ref, no enum, or an enum that is empty or not all text is an error, never an empty list.
 */
function typesInSpec(): string[] {
  const spec = vendoredSpec as unknown as Spec; // boundary: the JSON is typed by its literal shape, we read three paths of it
  const ref = spec.components?.schemas?.Anomaly?.properties?.type?.$ref;
  const prefix = "#/components/schemas/";
  if (!ref?.startsWith(prefix)) throw new Error("Anomaly.type in the vendored spec has no $ref to a schema: the type list is gone");
  const list = spec.components?.schemas?.[ref.slice(prefix.length)]?.enum;
  if (!Array.isArray(list) || list.length === 0 || !list.every((t) => typeof t === "string")) {
    throw new Error(`${ref} in the vendored spec is not a non-empty list of names`);
  }
  return list;
}

describe("anomaly wording", () => {
  it("words every type automation-service emits", () => {
    const missing = typesInSpec().filter((type) => !ANOMALY_TYPES.includes(type as AnomalyType));
    expect(missing, `anomaly types with no wording in anomalyWording.ts: ${missing.join(", ")}`).toEqual([]);
  });

  it.each(ANOMALY_TYPES)("%s has a title in words and a sentence from its detail", (type) => {
    expect(anomalyTitle(type)).not.toMatch(/_/);
    expect(anomalyTitle(type)).not.toBe(type);
    expect(anomalySentence(type, FIXTURE[type].detail)).toBe(FIXTURE[type].sentence);
  });

  it("says a sale for a sale, and nothing when a field of an unclear trade is missing (meta#606)", () => {
    const detail = { shipSymbol: "S-1", tradeSymbol: "IRON", action: "sell", units: 3 };
    expect(anomalyTitle("trade_unclear")).toBe("Trade unclear");
    expect(anomalySentence("trade_unclear", detail)).toBe("At the time limit it was still unknown whether the sale of 3 IRON by S-1 happened. Check the ship; if you hold it, hand it back.");
    for (const field of Object.keys(detail)) expect(anomalySentence("trade_unclear", { ...detail, [field]: undefined })).toBeNull();
  });

  it("words copy_difference as Stored copy corrected, for a ship, a contract and the agent", () => {
    expect(anomalyTitle("copy_difference")).toBe("Stored copy corrected");
    expect(anomalySentence("copy_difference", { kind: "contract", subject: "c-9", fields: ["accepted"] })).toBe(
      "Contract c-9: accepted differed from the game; the stored copy now holds the game's values.",
    );
    expect(anomalySentence("copy_difference", { kind: "agent", subject: "ME", fields: ["credits"] })).toBe(
      "Agent ME: credits differed from the game; the stored copy now holds the game's values.",
    );
  });

  it.each([
    ["no kind", { subject: "S-1", fields: ["cargo"] }],
    ["an unknown kind", { kind: "waypoint", subject: "S-1", fields: ["cargo"] }],
    ["no subject", { kind: "ship", fields: ["cargo"] }],
    ["no fields", { kind: "ship", subject: "S-1" }],
    ["empty fields", { kind: "ship", subject: "S-1", fields: [] }],
    ["a field that is not text", { kind: "ship", subject: "S-1", fields: ["cargo", 3] }],
  ])("gives no sentence for copy_difference with %s", (_, detail) => {
    expect(anomalySentence("copy_difference", detail)).toBeNull();
  });

  it("titles a worn ship Ship condition low and names each part", () => {
    expect(anomalyTitle("ship_condition_low")).toBe("Ship condition low");
    const detail = { shipSymbol: "S-9", part: "frame", conditionPercent: 7, thresholdPercent: 30 };
    expect(anomalySentence("ship_condition_low", detail)).toBe("Frame at 7 % on S-9 (limit 30 %)");
    expect(anomalySentence("ship_condition_low", { ...detail, part: "reactor" })).toBe("Reactor at 7 % on S-9 (limit 30 %)");
    expect(anomalySentence("ship_condition_low", { ...detail, part: "hull" })).toBeNull();
    expect(anomalySentence("ship_condition_low", { ...detail, part: "constructor" })).toBeNull();
  });

  it("knows exactly the types of the fixture", () => {
    expect(ANOMALY_TYPES.slice().sort()).toEqual(Object.keys(FIXTURE).sort());
  });

  it("titles an unknown type as the type with spaces, and gives it no sentence", () => {
    expect(anomalyTitle("brand_new_thing")).toBe("Brand new thing");
    expect(anomalyTitle("constructor")).toBe("Constructor");
    expect(anomalySentence("brand_new_thing", { a: 1 })).toBeNull();
    expect(anomalySentence("constructor", {})).toBeNull();
  });

  it.each(ANOMALY_TYPES)("%s gives no sentence, never undefined or NaN, when its fields are missing or not numbers", (type) => {
    expect(anomalySentence(type, {})).toBeNull();
    const wrong = Object.fromEntries(Object.keys(FIXTURE[type].detail).map((key) => [key, "x"]));
    expect(anomalySentence(type, wrong)).toBeNull();
  });

  it("says each reason of a stalled-earnings anomaly, in the order given, and skips one it has no numbers for", () => {
    expect(
      anomalySentence("earnings_stalled", {
        reasons: ["credits_flat", "no_earnings", "profit_drop", "unknown_reason"],
        windowHours: 6.4,
        windowMinutes: 60,
        latestCreditsPerHour: 120.4,
      }),
    ).toBe("Credits flat for 6 h; Nothing sold in the last 60 min");
    expect(
      anomalySentence("earnings_stalled", { reasons: ["profit_drop"], latestCreditsPerHour: 120.4, avg6hCreditsPerHour: 300 }),
    ).toBe("Credits per hour fell to 120 from 300");
  });

  it("says prices were never read in person for a null age, and nothing for a missing one", () => {
    expect(anomalySentence("market_stale", { market: "X1-A-M5", staleMinutes: null })).toBe("Prices never read in person");
    expect(anomalySentence("market_stale", { market: "X1-A-M5" })).toBeNull();
  });
});

describe("deliveryWords", () => {
  it("says delivered, not delivered yet, and how many tries failed", () => {
    expect(deliveryWords("2026-12-10T10:00:00Z", 3)).toBe("Delivered to the supervisor");
    expect(deliveryWords(null, 0)).toBe("Not delivered to the supervisor yet");
    expect(deliveryWords(null, 1)).toBe("Not delivered to the supervisor: 1 try failed");
    expect(deliveryWords(null, 4)).toBe("Not delivered to the supervisor: 4 tries failed");
  });
});
