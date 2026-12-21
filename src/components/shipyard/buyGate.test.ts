import { describe, expect, it } from "vitest";
import type { Knob } from "../../api/automationService";
import { RESERVE_FLOOR_KNOB } from "../autopilot/knobCatalogue";
import { LOG_IN_REASON, NO_CONTROL_SCOPE_REASON } from "../../context/OperatorContext";
import { HELD_REASON, buyGate, floorShortfall, type BuyGateInput } from "./buyGate";

const knob = (name: string, value: number): Knob =>
  ({ name, class: "policy", value, default: 0, min: 0, max: 1e6, description: "" });

const FLOOR = 5000;
const PRICE = 3000;

/** The default case: signed in with the scope, both reads answered, a priced type, nothing in flight, floor 5,000, 10,000 credits. */
const ok: BuyGateInput = {
  price: PRICE,
  agent: { status: "success", data: { credits: 10_000 } },
  knobs: { status: "success", data: [knob(RESERVE_FLOOR_KNOB, FLOOR)] },
  controlReason: undefined,
  purchasing: false,
  held: false,
};

const withCredits = (credits: number): BuyGateInput => ({ ...ok, agent: { status: "success", data: { credits } } });
const withFloor = (value: number): BuyGateInput => ({ ...ok, knobs: { status: "success", data: [knob(RESERVE_FLOOR_KNOB, value)] } });

describe("floorShortfall", () => {
  it("is 0 exactly at the floor and 1 one credit below it", () => {
    expect(floorShortfall({ credits: FLOOR + PRICE, price: PRICE, floor: FLOOR })).toBe(0);
    expect(floorShortfall({ credits: FLOOR + PRICE - 1, price: PRICE, floor: FLOOR })).toBe(1);
  });

  it("is the credits missing to reach the floor, also when the purchase would leave a debt", () => {
    expect(floorShortfall({ credits: 1000, price: PRICE, floor: FLOOR })).toBe(7000);
  });

  it("never fires with the floor at 0, however little is left", () => {
    expect(floorShortfall({ credits: 100, price: 100, floor: 0 })).toBe(0);
    expect(floorShortfall({ credits: 100, price: 3000, floor: 0 })).toBe(0);
  });
});

describe("buyGate", () => {
  it("the default case: Buy enabled with no reason, Confirm enabled, credits after and the floor shown", () => {
    expect(buyGate(ok)).toEqual({
      buy: { disabled: false, label: "Buy", title: undefined },
      confirm: { disabled: false, title: undefined },
      credits: 10_000,
      creditsAfter: 7000,
      floor: FLOOR,
      short: 0,
    });
  });

  it("allows a purchase that leaves exactly the floor, and blocks one credit below", () => {
    const at = buyGate(withCredits(FLOOR + PRICE));
    expect(at.buy).toEqual({ disabled: false, label: "Buy", title: undefined });
    expect(at.confirm.disabled).toBe(false);
    expect(at.short).toBe(0);

    const below = buyGate(withCredits(FLOOR + PRICE - 1));
    expect(below.buy).toEqual({ disabled: true, label: "Below the cash floor", title: "Below the reserve floor" });
    expect(below.confirm).toEqual({ disabled: true, title: "Below the reserve floor" });
    expect(below.short).toBe(1);
    expect(below.creditsAfter).toBe(FLOOR - 1);
  });

  it("at floor 0 the rule never fires: Buy is enabled for any affordable price, Confirm says what is missing when not", () => {
    expect(buyGate(withFloor(0)).buy.disabled).toBe(false);
    const broke = buyGate({ ...withFloor(0), agent: { status: "success", data: { credits: PRICE - 1 } } });
    expect(broke.buy).toEqual({ disabled: false, label: "Buy", title: undefined });
    expect(broke.confirm).toEqual({ disabled: true, title: "Not enough credits" });
    expect(broke.creditsAfter).toBe(-1);
  });

  // One row per way the floor or the credits can be unanswered: Buy is disabled with the reason and never says "Below the
  // cash floor" (the rule has not been checked), the floor and credits after show what is not known.
  it.each<[string, BuyGateInput, string, number | "Checking…" | "Could not read", number | null]>([
    ["floor read pending", { ...ok, knobs: { status: "pending", data: undefined } }, "Checking the reserve floor…", "Checking…", 7000],
    ["floor read failed", { ...ok, knobs: { status: "error", data: undefined } }, "Could not read the reserve floor", "Could not read", 7000],
    [
      "floor read failed holding old data",
      { ...ok, knobs: { status: "error", data: [knob(RESERVE_FLOOR_KNOB, 0)] } },
      "Could not read the reserve floor",
      "Could not read",
      7000,
    ],
    ["knobs answered null", { ...ok, knobs: { status: "success", data: null } }, "Could not read the reserve floor", "Could not read", 7000],
    [
      "the floor knob absent from the list",
      { ...ok, knobs: { status: "success", data: [knob("other.knob", 1)] } },
      "Could not read the reserve floor",
      "Could not read",
      7000,
    ],
    ["agent read pending", { ...ok, agent: { status: "pending", data: undefined } }, "Checking your credits…", FLOOR, null],
    ["agent read failed", { ...ok, agent: { status: "error", data: undefined } }, "Could not read your credits", FLOOR, null],
    [
      "agent read failed holding old data",
      { ...ok, agent: { status: "error", data: { credits: 1_000_000 } } },
      "Could not read your credits",
      FLOOR,
      null,
    ],
  ])("%s: Buy disabled with its reason, never the floor label", (_name, input, title, floor, creditsAfter) => {
    const gate = buyGate(input);
    expect(gate.buy).toEqual({ disabled: true, label: "Buy", title });
    expect(gate.confirm).toEqual({ disabled: true, title });
    expect(gate.floor).toBe(floor);
    expect(gate.creditsAfter).toBe(creditsAfter);
    expect(gate.short).toBe(0);
  });

  it("credits is the answered balance, and null for a pending, failed or failed-with-old-data agent read", () => {
    expect(buyGate(withCredits(1234)).credits).toBe(1234);
    expect(buyGate({ ...ok, agent: { status: "pending", data: undefined } }).credits).toBeNull();
    expect(buyGate({ ...ok, agent: { status: "error", data: undefined } }).credits).toBeNull();
    expect(buyGate({ ...ok, agent: { status: "error", data: { credits: 1_000_000 } } }).credits).toBeNull();
  });

  it("answers the unanswered floor before the unanswered credits", () => {
    const gate = buyGate({ ...ok, knobs: { status: "pending", data: undefined }, agent: { status: "pending", data: undefined } });
    expect(gate.buy.title).toBe("Checking the reserve floor…");
  });

  // First match wins: no price, no scope, a purchase under way, then the reads, then the floor.
  it("title order: no price comes before no scope, no scope before a purchase under way, that before the hold, the hold before the reads", () => {
    const worst: BuyGateInput = {
      price: undefined,
      agent: { status: "pending", data: undefined },
      knobs: { status: "pending", data: undefined },
      controlReason: NO_CONTROL_SCOPE_REASON,
      purchasing: true,
      held: true,
    };
    expect(buyGate(worst).buy.title).toBe("Dock a ship here to see price & buy");
    expect(buyGate({ ...worst, price: PRICE }).buy.title).toBe(NO_CONTROL_SCOPE_REASON);
    expect(buyGate({ ...worst, price: PRICE, controlReason: undefined }).buy.title).toBe("A purchase is under way");
    expect(buyGate({ ...worst, price: PRICE, controlReason: undefined, purchasing: false }).buy.title).toBe(HELD_REASON);
    expect(buyGate({ ...worst, price: PRICE, controlReason: undefined, purchasing: false, held: false }).buy.title).toBe("Checking the reserve floor…");
    expect(buyGate({ ...worst, price: PRICE, controlReason: undefined, purchasing: false, held: false, knobs: ok.knobs }).buy.title).toBe(
      "Checking your credits…",
    );
  });

  it("an unpriced type has no credits after, no shortfall and a disabled Buy even when both reads answered", () => {
    const gate = buyGate({ ...ok, price: undefined });
    expect(gate.buy).toEqual({ disabled: true, label: "Buy", title: "Dock a ship here to see price & buy" });
    expect(gate.creditsAfter).toBeNull();
    expect(gate.short).toBe(0);
    expect(gate.floor).toBe(FLOOR);
  });

  it("without the scope Buy is disabled with the scope reason even when the rule would fire", () => {
    const gate = buyGate({ ...withCredits(FLOOR + PRICE - 1), controlReason: NO_CONTROL_SCOPE_REASON });
    expect(gate.buy.disabled).toBe(true);
    expect(gate.buy.title).toBe(NO_CONTROL_SCOPE_REASON);
    expect(gate.confirm).toEqual({ disabled: true, title: NO_CONTROL_SCOPE_REASON });
  });

  it("logged out, Buy says to log in, even for a type with no price; Confirm says it too", () => {
    expect(buyGate({ ...ok, price: undefined, controlReason: LOG_IN_REASON }).buy.title).toBe(LOG_IN_REASON);
    expect(buyGate({ ...ok, controlReason: LOG_IN_REASON }).confirm).toEqual({ disabled: true, title: LOG_IN_REASON });
  });

  it("a hold disables Buy and Confirm with its reason, before the floor and credits reasons, and keeps the label when short", () => {
    const gate = buyGate({ ...withCredits(FLOOR + PRICE - 1), held: true });
    expect(gate.buy).toEqual({ disabled: true, label: "Below the cash floor", title: HELD_REASON });
    expect(gate.confirm).toEqual({ disabled: true, title: HELD_REASON });
    expect(buyGate({ ...ok, held: true, controlReason: NO_CONTROL_SCOPE_REASON }).buy.title).toBe(NO_CONTROL_SCOPE_REASON);
    expect(buyGate({ ...ok, held: true, purchasing: true }).buy.title).toBe("A purchase is under way");
  });

  it("while a purchase is under way Buy and Confirm are both disabled with that reason", () => {
    const gate = buyGate({ ...ok, purchasing: true });
    expect(gate.buy).toEqual({ disabled: true, label: "Buy", title: "A purchase is under way" });
    expect(gate.confirm).toEqual({ disabled: true, title: "A purchase is under way" });
  });
});
