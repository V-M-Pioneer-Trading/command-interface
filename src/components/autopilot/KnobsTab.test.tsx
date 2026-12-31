import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import {
  LOG_IN_REASON,
  NO_ADVISE_SCOPE_REASON,
  OperatorContext,
  type Operator,
} from "../../context/OperatorContext";
import { queryKeys } from "../../hooks/queryKeys";
import { AlertBanner } from "../layout/AlertBanner";
import { automationService } from "../../api/automationService";
import type { CalibratedModel, EventLogEntry, Knob, KnobClass } from "../../api/automationService";
import { ApiError } from "../../api/client";
import { KnobsTab } from "./KnobsTab";

const knob = (name = "minMargin", cls: KnobClass = "policy", value = 3, def = 3): Knob =>
  ({ name, class: cls, value, min: 0, max: 10, default: def, description: "d" });

const planner = (over: Partial<CalibratedModel["provenance"]> = {}, byWaypoint: Record<string, number> = {}): CalibratedModel => ({
  creditsPerCycleByWaypoint: byWaypoint,
  fleetCreditsPerCycle: 5000,
  speedUnitsPerHour: 34,
  overheadHours: 0.4,
  fuelCreditsPerUnitDistance: 6,
  provenance: {
    waypointsWithOwnAverage: [],
    refuelSampleCount: 0,
    flightSampleCount: 0,
    miningSampleCount: 0,
    fuel: "prior",
    overhead: "prior",
    speed: "prior",
    creditsPerCycle: "prior",
    ...over,
  },
});

const signedIn = (scopes: string[]): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (s) => scopes.includes(s),
});
const signedOut: Operator = { ...signedIn([]), isSignedIn: false, getToken: () => Promise.resolve(null) };

function show(who: string[] | Operator, knobs: Knob[] = [knob()], modelAsked = false) {
  const getKnobs = vi.spyOn(automationService, "getKnobs").mockResolvedValue(knobs);
  // A test that wants other answers spies before `show`.
  if (!vi.isMockFunction(automationService.getPlannerModel)) vi.spyOn(automationService, "getPlannerModel").mockResolvedValue(planner());
  if (!vi.isMockFunction(automationService.getEvents)) vi.spyOn(automationService, "getEvents").mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const ui = (w: string[] | Operator, asked = modelAsked, shown = true) => (
    <QueryClientProvider client={client}>
      <AlertProvider>
        <AlertBanner />
        <OperatorContext.Provider value={Array.isArray(w) ? signedIn(w) : w}>
          {shown && <KnobsTab modelAsked={asked} />}
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>
  );
  const view = render(ui(who));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return {
    input: () => screen.findByRole<HTMLInputElement>("spinbutton"),
    invalidate,
    getKnobs,
    client,
    as: (w: string[] | Operator) => { view.rerender(ui(w)); },
    /** The route turns to (or away from) `#/autopilot/model` while the tab stays mounted. */
    askModel: (asked: boolean) => { view.rerender(ui(who, asked)); },
    /** Another tab, then the Knobs tab again: it mounts anew on the same query client. */
    leaveAndReturn: () => {
      view.rerender(ui(who, modelAsked, false));
      view.rerender(ui(who));
    },
    /** What a 15 s poll brings. */
    poll: (next: Knob[]) => act(async () => { client.setQueryData(queryKeys.knobs(), next); await tick(); }),
    refetch: () => act(async () => { await client.refetchQueries({ queryKey: queryKeys.knobs() }); await tick(); }),
  };
}

const list = () => within(screen.getByRole("region", { name: "Knob list" }));
const card = () => within(screen.getByRole("region", { name: "Knob" }));
const row = (name: string) => {
  const el = list().getByText(name).closest("button");
  if (!el) throw new Error("no row for " + name);
  return el;
};
const value = () => screen.getByRole<HTMLInputElement>("spinbutton").value;
const type = (v: string) => { fireEvent.change(screen.getByRole("spinbutton"), { target: { value: v } }); };
const press = (name: string | RegExp) => { fireEvent.click(screen.getByRole("button", { name })); };
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const submit = () => {
  const form = screen.getByRole("spinbutton").closest("form");
  if (!form) throw new Error("no form");
  fireEvent.submit(form);
};
const picked = () => card().getByRole("heading", { level: 3 }).textContent;
/** A save reaches `setKnob` only after `await getToken()`: let a wrong one arrive before asserting there is none. */
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// The old Knobs panel's behaviour, pinned on that panel before it moved (commit 06021b9c) and run unchanged against the tab.
describe("Knobs tab scope gating", () => {
  it("lets planner:advise without fleet:control edit", async () => {
    const input = await show(["planner:advise"]).input();
    expect(input.disabled).toBe(false);
    expect(screen.queryByText(/read-only/)).toBeNull();
  });

  it("is read-only with fleet:control alone", async () => {
    const input = await show(["fleet:control"]).input();
    expect(input.disabled).toBe(true);
    expect(screen.getByText(NO_ADVISE_SCOPE_REASON)).toBeTruthy();
  });

  it("renders inputs and Save disabled, with the log-in wording, when signed out", async () => {
    const input = await show(signedOut).input();
    expect(input.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    expect(screen.getByText(LOG_IN_REASON)).toBeTruthy();
  });

  it("says why each gated control is disabled, in its title", async () => {
    const input = await show(signedOut).input();
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(input.title).toBe(LOG_IN_REASON);
    expect(save.title).toBe(LOG_IN_REASON);
  });

  it("saves with planner:advise: setKnob gets the name, the value and the session token", async () => {
    const setKnob = vi.spyOn(automationService, "setKnob").mockResolvedValue(knob("minMargin", "policy", 5));
    const input = await show(["planner:advise"]).input();
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => { expect(setKnob).toHaveBeenCalledWith("minMargin", 5, "t"); });
  });

  it("tells the operator when a save fails", async () => {
    vi.spyOn(automationService, "setKnob").mockRejectedValue(new Error("Knob is out of range"));
    const input = await show(["planner:advise"]).input();
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByText("Knob is out of range")).closest(".lcars-alert--error")).toBeTruthy();
  });

  it("after a save refreshes the knobs, the events and the model, nothing else", async () => {
    vi.spyOn(automationService, "setKnob").mockResolvedValue(knob("minMargin", "policy", 5));
    const { input, invalidate } = show(["planner:advise"]);
    fireEvent.change(await input(), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => { expect(invalidate).toHaveBeenCalledTimes(3); });
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      queryKeys.knobs(),
      queryKeys.autopilotEvents(),
      queryKeys.plannerModel(),
    ]);
  });
});

describe("Knobs tab class switch", () => {
  const all = [
    knob("replan.debounceSeconds", "policy"),
    knob("anomaly.shipIdleMinutes", "alert"),
    knob("fuel.creditsPerUnitDistancePrior", "model"),
  ];

  it("lists the three classes with a count, Policy chosen at first", async () => {
    show(["planner:advise"], all);
    const switcher = await screen.findByRole("group", { name: "Knob class" });
    const blocks = within(switcher).getAllByRole("button");
    expect(blocks.map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["Policy 1", "true"],
      ["Alerts 1", "false"],
      ["Model 1 \u00b7 0 measured", "false"],
    ]);
  });

  it("shows only the chosen class's knobs", async () => {
    show(["planner:advise"], all);
    await screen.findByRole("region", { name: "Knob list" });
    const shown = (name: string) => list().queryByText(name) !== null;
    expect([shown("replan.debounceSeconds"), shown("anomaly.shipIdleMinutes")]).toEqual([true, false]);
    press(/Alerts/);
    expect([shown("replan.debounceSeconds"), shown("anomaly.shipIdleMinutes")]).toEqual([false, true]);
  });

  it("picks the first row of a clicked class; Changed keeps the pick and, off again, shows the pick's class", async () => {
    show(["planner:advise"], [
      knob("replan.debounceSeconds", "policy"),
      knob("anomaly.shipIdleMinutes", "alert"),
      knob("anomaly.earningsStalledMinutes", "alert", 4),
    ]);
    await screen.findByRole("region", { name: "Knob list" });
    expect(picked()).toBe("replan.debounceSeconds");
    press(/Alerts/);
    expect(picked()).toBe("anomaly.shipIdleMinutes");
    press(/Changed/);
    expect(picked()).toBe("anomaly.shipIdleMinutes");
    expect(button(/Alerts/).getAttribute("aria-pressed")).toBe("false");
    press(/Changed/);
    expect(button(/Alerts/).getAttribute("aria-pressed")).toBe("true");
    press(/Changed/);
    press(/Policy/);
    expect(button(/Changed/).getAttribute("aria-pressed")).toBe("false");
    expect(picked()).toBe("replan.debounceSeconds");
  });

  it("opens a picked knob of another class in its class when Changed goes off", async () => {
    show(["planner:advise"], [knob("replan.debounceSeconds"), knob("fuel.creditsPerUnitDistancePrior", "model", 4)]);
    await screen.findByRole("region", { name: "Knob list" });
    press(/Changed/);
    fireEvent.click(row("fuel.creditsPerUnitDistancePrior"));
    press(/Changed/);
    expect(button(/Model/).getAttribute("aria-pressed")).toBe("true");
    expect(row("fuel.creditsPerUnitDistancePrior").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Knobs tab drafts", () => {
  const four = (v = 3) => [
    knob("mine.taskWeight", "policy", v),
    knob("contract.taskWeight"),
    knob("credit.reserveFloor"),
    knob("replan.debounceSeconds"),
    knob("anomaly.shipIdleMinutes", "alert"),
  ];

  it("keeps a typed value across picks, a class switch, Changed and a poll, and marks the row", async () => {
    const { input, poll } = show(["planner:advise"], four());
    fireEvent.change(await input(), { target: { value: "7" } });
    for (const name of ["contract.taskWeight", "credit.reserveFloor", "replan.debounceSeconds"]) fireEvent.click(row(name));
    press(/Alerts/);
    press(/Changed/);
    press(/Changed/);
    press(/Policy/);
    await poll(four(5));
    expect(row("mine.taskWeight").textContent).toContain("not saved");
    fireEvent.click(row("mine.taskWeight"));
    expect(value()).toBe("7");
  });

  it("marks not saved over changed", async () => {
    const { input } = show(["planner:advise"], [knob("minMargin", "policy", 4)]);
    await input();
    expect(row("minMargin").textContent).toContain("changed");
    type("7");
    expect(row("minMargin").textContent).toContain("not saved");
    expect(row("minMargin").textContent).not.toContain("changed");
  });

  const at = (v: number) => [knob("minMargin", "policy", v)];
  const from = async (v: number) => {
    const view = show(["planner:advise"], at(v));
    await view.input();
    return view;
  };

  it("adopts a new server value while the draft is untouched", async () => {
    const { poll } = await from(3);
    await poll(at(5));
    expect(value()).toBe("5");
  });

  it("leaves an unsaved draft alone when the server value moves", async () => {
    const { poll } = await from(3);
    type("7");
    await poll(at(5));
    expect(value()).toBe("7");
  });

  it("adopts the server value once it matches the draft (own save landed)", async () => {
    const { poll } = await from(3);
    type("7");
    await poll(at(7));
    expect(value()).toBe("7");
    // The draft is clean again, so the next server move is adopted too.
    await poll(at(2));
    expect(value()).toBe("2");
  });

  it("does not re-adopt on later renders after skipping a poll for a dirty draft", async () => {
    const { poll } = await from(3);
    type("7");
    await poll(at(5));
    // Same server value again, draft changed back to the old baseline: still the user's.
    type("3");
    await poll(at(5));
    expect(value()).toBe("3");
    expect(button("Save").disabled).toBe(false);
  });

  it("keeps a value typed back to where the draft began when the server moves again", async () => {
    const { poll } = await from(3);
    type("7");
    await poll(at(5));
    type("3");
    await poll(at(8));
    expect(value()).toBe("3");
  });

  it("has nothing to save once the typed value is the server's, and then follows it", async () => {
    const { poll } = await from(3);
    type("7");
    await poll(at(5));
    type("5");
    expect(button("Save").disabled).toBe(true);
    await poll(at(8));
    expect(value()).toBe("8");
  });

  it("never takes a blank field as 0", async () => {
    const { poll } = await from(0);
    type("");
    await poll(at(5));
    expect(value()).toBe("");
  });

  it("keeps the draft through a failed read", async () => {
    const { getKnobs, refetch } = await from(3);
    type("7");
    getKnobs.mockRejectedValueOnce(new Error("down"));
    await refetch();
    expect(screen.getByText("down")).toBeTruthy();
    await refetch();
    expect(value()).toBe("7");
  });

  it("keeps the card on its knob when a poll reorders knobs or adds one first", async () => {
    const two = [knob("zz.first"), knob("zz.second")];
    const { input, poll } = show(["planner:advise"], two);
    await input();
    type("7");
    await poll([knob("aa.new"), ...two].reverse());
    expect(picked()).toBe("zz.first");
    expect(value()).toBe("7");
  });
});

describe("Knobs tab saving", () => {
  const two = [knob("mine.taskWeight"), knob("contract.taskWeight")];
  const spy = (answer: Knob = knob("contract.taskWeight", "policy", 6)) =>
    vi.spyOn(automationService, "setKnob").mockResolvedValue(answer);

  it("saves the picked knob only, and the other draft stays open", async () => {
    const setKnob = spy();
    const { input } = show(["planner:advise"], two);
    fireEvent.change(await input(), { target: { value: "5" } });
    fireEvent.click(row("contract.taskWeight"));
    type("6");
    press("Save");
    await vi.waitFor(() => { expect(setKnob.mock.calls).toEqual([["contract.taskWeight", 6, "t"]]); });
    expect(row("mine.taskWeight").textContent).toContain("not saved");
  });

  it("sends one save for a submit of the form", async () => {
    const setKnob = spy();
    const { input } = show(["planner:advise"], [knob("contract.taskWeight")]);
    await input();
    type("6");
    submit();
    await vi.waitFor(() => { expect(setKnob.mock.calls).toEqual([["contract.taskWeight", 6, "t"]]); });
  });

  it("sends nothing on a submit that Save would refuse", async () => {
    const setKnob = spy().mockReturnValue(new Promise<Knob>(() => undefined));
    const { input, as } = show(["planner:advise"]);
    await input();
    for (const v of ["3", "", "11"]) {
      type(v);
      submit();
    }
    type("5");
    as(signedOut);
    submit();
    expect(setKnob).not.toHaveBeenCalled();
    as(["planner:advise"]);
    press("Save");
    await vi.waitFor(() => { expect(button("Save").title).toBe("Saving\u2026"); });
    expect(screen.getByRole("status").textContent).toBe("Saving\u2026");
    submit();
    await flush();
    expect(setKnob).toHaveBeenCalledTimes(1);
  });

  it("is done as soon as the save answers, before the knobs are read again", async () => {
    const setKnob = spy(knob("minMargin", "policy", 5));
    const { input, getKnobs } = show(["planner:advise"]);
    await input();
    getKnobs.mockReturnValue(new Promise<Knob[]>(() => undefined));
    type("5");
    press("Save");
    await vi.waitFor(() => { expect(row("minMargin").textContent).not.toContain("not saved"); });
    await vi.waitFor(() => { expect(button("Increase").disabled).toBe(false); });
    press("Save");
    submit();
    await flush();
    expect(setKnob).toHaveBeenCalledTimes(1);
  });

  it("says why Save is disabled for a value out of range", async () => {
    const { input } = show(["planner:advise"]);
    await input();
    type("11");
    const why = screen.getByText("Must be a number between 0 and 10");
    expect(button("Save").getAttribute("aria-describedby")).toBe(why.id);
    expect(screen.getByRole("spinbutton").className).toContain("is-invalid");
  });

  it.each([
    ["a visitor", signedOut, LOG_IN_REASON],
    ["an operator without planner:advise", signedIn(["fleet:control"]), NO_ADVISE_SCOPE_REASON],
  ])("disables every control of the card for %s, with the reason", async (_, who, reason) => {
    const setKnob = spy();
    const { input } = show(who, [knob("minMargin", "policy", 4)]);
    await input();
    const controls = [screen.getByRole<HTMLInputElement>("spinbutton"), button("Decrease"), button("Increase"), button("Save"), button("Back to 3")];
    for (const control of controls) {
      expect([control.disabled, control.title]).toEqual([true, reason]);
      fireEvent.click(control);
    }
    expect(value()).toBe("4");
    expect(setKnob).not.toHaveBeenCalled();
    for (const usable of [row("minMargin"), button(/Alerts/), button(/Changed/)]) expect(usable.disabled).toBe(false);
  });

  it("disables the card, not the list or the filters, while a save is out", async () => {
    spy().mockReturnValue(new Promise<Knob>(() => undefined));
    const { input } = show(["planner:advise"]);
    await input();
    type("5");
    press("Save");
    await vi.waitFor(() => { expect(button("Increase").disabled).toBe(true); });
    for (const usable of [row("minMargin"), button(/Alerts/), button(/Changed/)]) expect(usable.disabled).toBe(false);
  });

  it("puts the default into the draft with Back to, and sends nothing", async () => {
    const setKnob = spy();
    const { input } = show(["planner:advise"], [knob("minMargin", "policy", 4)]);
    await input();
    press("Back to 3");
    expect(value()).toBe("3");
    expect(button("Back to 3").disabled).toBe(true);
    expect(button("Back to 3").title).not.toBe("");
    await flush();
    expect(setKnob).not.toHaveBeenCalled();
    expect(["Decrease", "Increase", "Back to 3"].map((n) => button(n).type)).toEqual(["button", "button", "button"]);
  });
});

describe("Knobs tab steps", () => {
  it.each([
    [0, 10, 1, "Increase", "1.5"],
    [1, 20, 3, "Increase", "4"],
    [0, 1, 0.1, "Increase", "0.15"],
    [0, 1, 0.1, "Decrease", "0.05"],
    [0.1, 168, 0.5, "Increase", "1"],
    [0.1, 168, 0.5, "Decrease", "0.1"],
    [0, 1e8, 20000, "Increase", "21000"],
    [-1e6, 1e6, -5000, "Increase", "-4900"],
    [0, 10, 10, "Increase", "10"],
  ])("in %s..%s from %s, %s gives %s", async (min, max, v, name, expected) => {
    const { input } = show(["planner:advise"], [{ ...knob("minMargin", "policy", v), min, max }]);
    await input();
    press(name);
    expect(value()).toBe(expected);
  });

  it("steps a blank field from the value in use", async () => {
    const { input } = show(["planner:advise"], [{ ...knob("minMargin", "policy", 20000), max: 1e8 }]);
    await input();
    type("");
    press("Increase");
    expect(value()).toBe("21000");
  });
});

// The eight real policy knob names, written out here and never imported from the map: a rename in the map must fail this.
const POLICY = {
  "Balance of work": ["mine.taskWeight", "contract.taskWeight"],
  Thresholds: ["contract.minProfitThreshold", "scout.stalenessThresholdHours", "scout.creditsPerRefresh"],
  Safety: ["credit.reserveFloor", "mine.failureRetryLimit"],
  Timing: ["replan.debounceSeconds"],
};
const mapped = Object.values(POLICY).flat().map((name) => knob(name));

describe("Knobs tab policy groups", () => {
  it("puts every real policy knob in its group", async () => {
    show(["planner:advise"], mapped);
    for (const [title, names] of Object.entries(POLICY)) {
      const group = await screen.findByRole("group", { name: title });
      for (const name of names) expect(within(group).getByText(name)).toBeTruthy();
    }
    expect(screen.queryByRole("group", { name: "Other" })).toBeNull();
  });

  it("shows a policy knob the map does not know under Other, and in no other group", async () => {
    show(["planner:advise"], [...mapped, knob("planner.unheardOf")]);
    const other = await screen.findByRole("group", { name: "Other" });
    expect(within(other).getByText("planner.unheardOf")).toBeTruthy();
    for (const title of Object.keys(POLICY)) {
      expect(within(screen.getByRole("group", { name: title })).queryByText("planner.unheardOf")).toBeNull();
    }
    // Every mapped knob stays where it was.
    for (const [title, names] of Object.entries(POLICY)) {
      for (const name of names) expect(within(screen.getByRole("group", { name: title })).getByText(name)).toBeTruthy();
    }
    // Drawn last.
    const titles = screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"));
    expect(titles.at(-1)).toBe("Other");
  });
});

describe("Knobs tab alert Timing group", () => {
  it("shows reconcile.intervalMinutes in the Timing group of Alerts, apart from the thresholds", async () => {
    show(["planner:advise"], [knob("anomaly.shipIdleMinutes", "alert"), knob("reconcile.intervalMinutes", "alert", 5, 5)]);
    await screen.findByRole("region", { name: "Knob list" });
    fireEvent.click(screen.getByRole("button", { name: /Alerts/ }));
    const timing = screen.getByRole("group", { name: "Timing" });
    expect(within(timing).getByText("reconcile.intervalMinutes")).toBeTruthy();
    expect(within(timing).queryByText("anomaly.shipIdleMinutes")).toBeNull();
    expect(list().getByText("anomaly.shipIdleMinutes")).toBeTruthy();
  });
});

describe("Knobs tab Changed", () => {
  it("lists every knob off its default from all three classes under headings that say the class", async () => {
    show(["planner:advise"], [
      knob("replan.debounceSeconds", "policy", 60, 30),
      knob("anomaly.shipIdleMinutes", "alert", 5, 5),
      knob("reconcile.intervalMinutes", "alert", 9, 5),
      knob("fuel.creditsPerUnitDistancePrior", "model", 9, 5),
    ]);
    await screen.findByRole("region", { name: "Knob list" });
    expect(button(/Changed/).textContent).toBe("Changed \u00b7 3");
    press(/Changed/);
    const headings = list().getAllByRole("group").map((g) => g.getAttribute("aria-label")).filter((l) => l !== "Knob class" && l !== "Filter");
    expect(headings).toEqual(["Timing", "Alerts \u00b7 Timing", "Model"]);
    const rows = list().getAllByRole("listitem").map((li) => [
      li.querySelector(".lcars-autopilot-knobs__name")?.textContent,
      li.querySelector("b")?.textContent,
    ]);
    expect(rows).toEqual([
      ["replan.debounceSeconds", "60"],
      ["reconcile.intervalMinutes", "9"],
      ["fuel.creditsPerUnitDistancePrior", "9 cr"],
    ]);
    expect(list().queryByText("anomaly.shipIdleMinutes")).toBeNull();
  });

  it("says so when every knob is at its default", async () => {
    show(["planner:advise"], mapped);
    await screen.findByRole("region", { name: "Knob list" });
    expect(button(/Changed/).textContent).toBe("Changed \u00b7 0");
    press(/Changed/);
    expect(list().getByText("Every knob is at its default")).toBeTruthy();
  });

  it("calls the value of a belief's knob an assumption", async () => {
    show(["planner:advise"], [knob("fuel.creditsPerUnitDistancePrior", "model"), knob("minMargin")]);
    await screen.findByRole("region", { name: "Knob list" });
    expect(card().getByText("In use now")).toBeTruthy();
    press(/Model/);
    expect(card().getByText("Assumption")).toBeTruthy();
    expect(card().queryByText("In use now")).toBeNull();
  });
});

describe("Knobs tab no-data answers", () => {
  it("says there are no knobs for an empty answer, not nothing", async () => {
    show(["planner:advise"], []);
    expect(await screen.findByText("No knobs")).toBeTruthy();
  });

  it("shows the error of a failed read, not 'No knobs'", async () => {
    vi.spyOn(automationService, "getKnobs").mockRejectedValue(new Error("down"));
    vi.spyOn(automationService, "getPlannerModel").mockResolvedValue(planner());
    vi.spyOn(automationService, "getEvents").mockResolvedValue([]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AlertProvider>
          <OperatorContext.Provider value={signedIn([])}>
            <KnobsTab modelAsked={false} />
          </OperatorContext.Provider>
        </AlertProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("down")).toBeTruthy();
    expect(screen.queryByText("No knobs")).toBeNull();
  });
});

// The values are formatted with the reader's locale, so the expectations are too.
const n = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 2 });

const SPEED = "travel.speedUnitsPerHourPrior";
const CREDITS = "mine.creditsPerCyclePrior";
const OVERHEAD = "cycle.overheadHoursPrior";
const FUEL = "fuel.creditsPerUnitDistancePrior";
const prior = (name: string, value: number): Knob => ({ ...knob(name, "model", value, value), max: 10000 });
const beliefKnobs = [prior(CREDITS, 4500), prior(SPEED, 30), prior(OVERHEAD, 0.3), prior(FUEL, 5)];
const MEASURED = { speed: "measured" as const, flightSampleCount: 12, miningSampleCount: 2, refuelSampleCount: 3 };

const modelAnswers = (model: CalibratedModel) => vi.spyOn(automationService, "getPlannerModel").mockResolvedValue(model);
const eventsAre = (events: EventLogEntry[]) => vi.spyOn(automationService, "getEvents").mockResolvedValue(events);
const ready = () => screen.findByRole("spinbutton");
const line = (label: string) => card().getByText(label).nextElementSibling?.textContent;
const pickRow = (name: string) => { fireEvent.click(row(name)); };

describe("Knobs tab beliefs", () => {
  it("shows each belief's row with what the planner uses, its unit and assumed or measured", async () => {
    modelAnswers(planner(MEASURED));
    show(["planner:advise"], beliefKnobs, true);
    await vi.waitFor(() => { expect(row(SPEED).textContent).toContain("measured"); });
    expect([CREDITS, SPEED, OVERHEAD, FUEL].map((name) => [...(row(name).lastElementChild?.children ?? [])].map((c) => c.textContent))).toEqual([
      ["assumed", `${n(4500)} cr`],
      ["measured", "34 units/h"],
      ["assumed", `${n(0.3)} h`],
      ["assumed", "5 cr"],
    ]);
    expect(button(/^Model/).textContent).toBe("Model 4 \u00b7 1 measured");
  });

  it("heads each belief's card with the belief's name, and says what the planner uses, from what, and the assumption", async () => {
    modelAnswers(planner(MEASURED));
    show(["planner:advise"], beliefKnobs, true);
    await vi.waitFor(() => { expect(row(SPEED).textContent).toContain("measured"); });
    const cards = [CREDITS, SPEED, OVERHEAD, FUEL].map((name) => {
      pickRow(name);
      expect(card().getByText(name)).toBeTruthy();
      const source = card().queryByText("Measured from") ? "Measured from" : "Observed so far";
      return [picked(), line("The planner uses"), source, line(source), line("Assumption")];
    });
    expect(cards).toEqual([
      ["Credits one mining cycle earns", `${n(4500)} cr \u00b7 assumed`, "Observed so far", "2 cycles", "4500 cr"],
      ["Ship speed", "34 units/h \u00b7 measured", "Measured from", "12 flights", "30 units/h"],
      ["Fixed time per cycle besides travel", `${n(0.3)} h \u00b7 assumed`, "Observed so far", "2 cycles", "0.3 h"],
      ["Fuel cost per unit of distance", "5 cr \u00b7 assumed", "Observed so far", "3 refuels", "5 cr"],
    ]);
  });

  it("lists credits per cycle by field in the credits card only, 'own average' only for a field with its own measurement", async () => {
    modelAnswers(planner({ waypointsWithOwnAverage: ["X1-A-B2"] }, { "X1-A-B10": 4200, "X1-A-B2": 11800 }));
    show(["planner:advise"], beliefKnobs, true);
    await screen.findByText(`1 of 2 fields measured \u00b7 fleet average ${n(5000)} cr`);
    const table = card().getByRole("table");
    expect(within(table).getAllByRole("row").map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ["Field", "Credits per cycle", "Scored on"],
      ["X1-A-B2", `${n(11800)} cr`, "own average"],
      ["X1-A-B10", `${n(4200)} cr`, "fleet average"],
    ]);
    pickRow(SPEED);
    expect(card().queryByRole("table")).toBeNull();
    expect(card().queryByText(/fields measured/)).toBeNull();
  });

  it("says no field is known yet", async () => {
    show(["planner:advise"], beliefKnobs, true);
    expect(await screen.findByText("No field is known to the planner yet")).toBeTruthy();
  });

  it("says that a measured value replaces the assumption, and quotes the half-life from its knob", async () => {
    show(["planner:advise"], [...beliefKnobs, prior("observation.halfLifeHours", 6)], true);
    await ready();
    expect(card().getByText(/This knob is the assumption\. A measured value replaces it by itself as ships finish cycles, flights and refuels\./).textContent).toContain(
      "An observation 6 h old counts half as much as a fresh one.",
    );
  });

  it("leaves the half-life sentence out when the knob read does not have the knob", async () => {
    show(["planner:advise"], beliefKnobs, true);
    await ready();
    expect(card().getByText(/This knob is the assumption/)).toBeTruthy();
    expect(card().queryByText(/An observation/)).toBeNull();
  });

  it("keeps a model knob that pairs with no belief an ordinary row and card", async () => {
    show(["planner:advise"], [prior("cycle.transactOverheadHoursPrior", 2), ...beliefKnobs], true);
    await ready();
    expect(picked()).toBe("cycle.transactOverheadHoursPrior");
    expect(card().getByText("In use now")).toBeTruthy();
    expect(card().queryByText("The planner uses")).toBeNull();
    expect(card().queryByText(/This knob is the assumption/)).toBeNull();
    expect(row("cycle.transactOverheadHoursPrior").textContent).not.toMatch(/assumed|measured/);
  });

  const unanswered = [
    ["is pending", () => vi.spyOn(automationService, "getPlannerModel").mockReturnValue(new Promise(() => undefined)), "loading\u2026", "Loading\u2026"],
    ["failed", () => vi.spyOn(automationService, "getPlannerModel").mockRejectedValue(new ApiError(500, "model down")), "read failed", "model down"],
    ["answered null", () => vi.spyOn(automationService, "getPlannerModel").mockResolvedValue(null as unknown as CalibratedModel), "unavailable", "The planner model is unavailable."],
  ] as const;

  const saysNothing = () => {
    expect(row(SPEED).textContent).not.toMatch(/assumed|measured|34|units\/h/);
    expect(row(SPEED).textContent).toContain("\u2014");
    expect(button(/^Model/).textContent).toBe("Model 4");
    for (const label of ["The planner uses", "Measured from", "Observed so far"]) expect(card().queryByText(label)).toBeNull();
    expect(card().queryByText(/fields measured/)).toBeNull();
    expect(card().queryByText(/\u00b7 (assumed|measured)/)).toBeNull();
  };

  it.each(unanswered)("states nothing as fact while the model read %s, and editing still saves", async (_, answer, mark, inCard) => {
    answer();
    const setKnob = vi.spyOn(automationService, "setKnob").mockResolvedValue(prior(SPEED, 31));
    show(["planner:advise"], beliefKnobs, true);
    await ready();
    pickRow(SPEED);
    await vi.waitFor(() => { expect(row(SPEED).textContent).toContain(mark); });
    expect(card().getByText(inCard)).toBeTruthy();
    saysNothing();
    expect(line("Assumption")).toBe("30 units/h");
    type("31");
    press("Save");
    await vi.waitFor(() => { expect(setKnob).toHaveBeenCalledWith(SPEED, 31, "t"); });
  });

  it("drops the answer it had when a refetch of the model fails", async () => {
    const get = modelAnswers(planner(MEASURED));
    const { client } = show(["planner:advise"], beliefKnobs, true);
    await vi.waitFor(() => { expect(row(SPEED).textContent).toContain("measured"); });
    pickRow(SPEED);
    get.mockRejectedValue(new ApiError(500, "model down"));
    await act(async () => { await client.refetchQueries({ queryKey: queryKeys.plannerModel() }); await new Promise((r) => setTimeout(r, 0)); });
    await vi.waitFor(() => { expect(row(SPEED).textContent).toContain("read failed"); });
    saysNothing();
  });

  it("shows a saved assumption at once, and no old author, while the model and event reads lag", async () => {
    const model = modelAnswers(planner());
    const events = eventsAre([changed("1", SPEED, 20, 30)]);
    vi.spyOn(automationService, "setKnob").mockResolvedValue(prior(SPEED, 40));
    const { getKnobs } = show(["planner:advise"], beliefKnobs, true);
    await ready();
    pickRow(SPEED);
    await screen.findByText(/^Last changed by/);
    model.mockReturnValue(new Promise(() => undefined));
    events.mockReturnValue(new Promise(() => undefined));
    getKnobs.mockReturnValue(new Promise<Knob[]>(() => undefined));
    type("40");
    press("Save");
    await vi.waitFor(() => { expect(line("The planner uses")).toBe("40 units/h \u00b7 assumed"); });
    expect(line("Assumption")).toBe("40 units/h");
    expect(row(SPEED).textContent).toContain("40 units/h");
    expect(card().queryByText(/^Last changed by/)).toBeNull();
  });

  it("marks not saved over the belief mark, and counts a changed belief knob under Changed with its belief mark", async () => {
    show(["planner:advise"], [{ ...prior(SPEED, 40), default: 30 }], true);
    await vi.waitFor(() => { expect(row(SPEED).textContent).toContain("assumed"); });
    expect(row(SPEED).textContent).not.toContain("changed");
    expect(button(/Changed/).textContent).toBe("Changed \u00b7 1");
    press(/Changed/);
    expect(row(SPEED).textContent).toContain("assumed");
    type("41");
    expect(row(SPEED).textContent).toContain("not saved");
    expect(row(SPEED).textContent).not.toContain("assumed");
  });

  it("starts on Model when the route asks for it, and turns to it later without losing a draft", async () => {
    const { askModel } = show(["planner:advise"], [knob("replan.debounceSeconds"), ...beliefKnobs]);
    await ready();
    expect(button(/^Policy/).getAttribute("aria-pressed")).toBe("true");
    type("7");
    press(/Changed/);
    askModel(true);
    expect(button(/^Model/).getAttribute("aria-pressed")).toBe("true");
    expect(button(/Changed/).getAttribute("aria-pressed")).toBe("false");
    expect(picked()).toBe("Credits one mining cycle earns");
    press(/^Policy/);
    expect(value()).toBe("7");
    expect(button(/^Policy/).getAttribute("aria-pressed")).toBe("true");
  });

  it("starts on the Model class on mount", async () => {
    show(["planner:advise"], [knob("replan.debounceSeconds"), ...beliefKnobs], true);
    await ready();
    expect(button(/^Model/).getAttribute("aria-pressed")).toBe("true");
    expect(picked()).toBe("Credits one mining cycle earns");
  });
});

function changed(id: string, name: string, previousValue: number, newValue: number, actor = "user_other"): EventLogEntry {
  return { id, type: "knob_changed", occurredAt: "2026-12-10T10:00:00Z", detail: { name, previousValue, newValue, actor } };
}

const me: Operator = { ...signedIn(["planner:advise"]), userId: "user_me" };
const changes = () => card().getByRole("list", { name: "Changes of this knob" });
const entries = () => within(changes()).getAllByRole("listitem");
const reverts = () => within(changes()).getAllByRole<HTMLButtonElement>("button");
const revert = (i = 0) => {
  const button = reverts()[i];
  if (!button) throw new Error(`no Revert ${String(i)}`);
  return button;
};

describe("Knobs tab changes of the picked knob", () => {
  const at = (value: number) => [knob("minMargin", "policy", value)];

  it("lists the picked knob's changes newest first with from, to and when, and who changed it last", async () => {
    eventsAre([changed("2", "minMargin", 2, 3), changed("9", "other", 1, 8), changed("1", "minMargin", 1, 2)]);
    show(me, at(3));
    await screen.findByRole("list", { name: "Changes of this knob" });
    const when = new Date("2026-12-10T10:00:00Z").toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    expect(entries().map((e) => e.textContent)).toEqual([
      `Operator \u00b7 ${when}2 \u2192 3Revert to 2`,
      `Operator \u00b7 ${when}1 \u2192 2Revert to 1`,
    ]);
    expect(card().getByText(`Last changed by Operator \u00b7 ${when}`)).toBeTruthy();
  });

  it("says nothing about who changed it last when the newest entry's value is not the one in use", async () => {
    eventsAre([changed("2", "minMargin", 2, 3)]);
    show(me, at(5));
    await screen.findByRole("list", { name: "Changes of this knob" });
    expect(card().queryByText(/^Last changed by/)).toBeNull();
  });

  it.each([
    ["the session's own user", me, "knob_changed", "user_me", "You"],
    ["another user", me, "knob_changed", "user_other", "Operator"],
    ["a user, read signed out", signedOut, "knob_changed", "user_me", "Operator"],
    ["a machine", me, "knob_changed", "mch_abc", "Supervisor"],
    ["a deploy's clamp", me, "knob_clamped", undefined, "Deploy"],
    ["no actor", me, "knob_changed", undefined, "Unknown"],
    ["anything else", me, "knob_changed", "org_42", "Unknown"],
  ])("names %s", async (_, who, eventType, actor, name) => {
    eventsAre([{ id: "1", type: eventType, occurredAt: "2026-12-10T10:00:00Z", detail: { name: "minMargin", previousValue: 1, newValue: 3, actor } }]);
    show(who, at(3));
    await screen.findByRole("list", { name: "Changes of this knob" });
    expect(entries()[0]?.textContent).toContain(`${name} \u00b7 `);
    expect(card().getByText(new RegExp(`^Last changed by ${name} \u00b7 `))).toBeTruthy();
    if (actor !== undefined) expect(document.body.textContent).not.toContain(actor);
  });

  const answered = async (client: QueryClient) => {
    await vi.waitFor(() => { expect(client.getQueryState(queryKeys.autopilotEvents())?.status).not.toBe("pending"); });
    await act(() => new Promise((r) => setTimeout(r, 0)));
  };

  it("draws nothing when no change is known", async () => {
    eventsAre([changed("9", "other", 1, 8)]);
    const { client } = show(me, at(3));
    await ready();
    await answered(client);
    expect(card().queryByText(/Changes of this knob|Changes could not|Last changed/)).toBeNull();
  });

  it("draws nothing while the events read is pending", async () => {
    vi.spyOn(automationService, "getEvents").mockReturnValue(new Promise(() => undefined));
    show(me, at(3));
    await ready();
    expect(card().queryByText(/Changes of this knob|Changes could not|Last changed/)).toBeNull();
  });

  it("says that changes could not be read, also after a refetch of an answer fails", async () => {
    const get = eventsAre([changed("2", "minMargin", 2, 3)]);
    const { client } = show(me, at(3));
    await screen.findByRole("list", { name: "Changes of this knob" });
    get.mockRejectedValue(new Error("down"));
    await act(async () => { await client.refetchQueries({ queryKey: queryKeys.autopilotEvents() }); await new Promise((r) => setTimeout(r, 0)); });
    await screen.findByText("Changes could not be read");
    expect(card().queryByRole("list", { name: "Changes of this knob" })).toBeNull();
    expect(card().queryByText(/^Last changed by/)).toBeNull();
  });
});

// meta#466
describe("Knobs tab while a save is out", () => {
  const at = () => [knob("minMargin", "policy", 3)];

  it("sends one save for two clicks on Save in the same instant", async () => {
    const setKnob = vi.spyOn(automationService, "setKnob").mockReturnValue(new Promise(() => undefined));
    await show(me, at()).input();
    type("5");
    const save = button("Save");
    act(() => {
      save.click();
      save.click();
    });
    await flush();
    expect(setKnob.mock.calls).toEqual([["minMargin", 5, "t"]]);
  });

  describe.each([
    ["Save", () => { type("5"); press("Save"); }],
    ["Revert", () => { fireEvent.click(revert()); }],
  ])("started by %s, after leaving the tab and coming back", (_, start) => {
    const leaveDuringSave = async () => {
      eventsAre([changed("2", "minMargin", 2, 3)]);
      let answer: (saved: Knob) => void = () => undefined;
      let fail: (err: Error) => void = () => undefined;
      const setKnob = vi.spyOn(automationService, "setKnob").mockReturnValue(new Promise((resolve, reject) => { answer = resolve; fail = reject; }));
      const view = show(me, at());
      await screen.findByRole("list", { name: "Changes of this knob" });
      start();
      await vi.waitFor(() => { expect(setKnob).toHaveBeenCalledTimes(1); });
      view.leaveAndReturn();
      await screen.findByRole("list", { name: "Changes of this knob" });
      return { setKnob, answer: (saved: Knob) => { answer(saved); }, fail: (err: Error) => { fail(err); } };
    };
    const shut = () => [button("Save"), revert()].map((b) => [b.disabled, b.title]);

    it("keeps Save and Revert shut with the reason until it answered", async () => {
      const { setKnob, answer } = await leaveDuringSave();
      expect(shut()).toEqual([[true, "Saving\u2026"], [true, "Saving\u2026"]]);
      submit();
      fireEvent.click(revert());
      await flush();
      expect(setKnob).toHaveBeenCalledTimes(1);
      await act(async () => { answer(knob("minMargin", "policy", 5)); await Promise.resolve(); });
      await vi.waitFor(() => { expect(revert().disabled).toBe(false); });
      type("7");
      expect(button("Save").disabled).toBe(false);
    });

    it("opens both again and shows the error when it failed", async () => {
      const { fail } = await leaveDuringSave();
      await act(async () => { fail(new Error("Knob is out of range")); await Promise.resolve(); });
      expect((await screen.findByText("Knob is out of range")).closest(".lcars-alert--error")).toBeTruthy();
      await vi.waitFor(() => { expect(revert().disabled).toBe(false); });
      type("7");
      expect(button("Save").disabled).toBe(false);
    });
  });
});

describe("Knobs tab Revert", () => {
  const at = (value: number) => [knob("minMargin", "policy", value), knob("zz.other")];
  const open = async (who: Operator | string[], value = 3, events = [changed("2", "minMargin", 2, 3)]) => {
    const get = eventsAre(events);
    const view = show(who, at(value));
    await screen.findByRole("list", { name: "Changes of this knob" });
    return { ...view, get };
  };

  it("sends one save of the old value with the session token, and keeps an open draft", async () => {
    const setKnob = vi.spyOn(automationService, "setKnob").mockResolvedValue(knob("minMargin", "policy", 2));
    const { getKnobs } = await open(me);
    getKnobs.mockReturnValue(new Promise<Knob[]>(() => undefined));
    type("7");
    fireEvent.click(revert());
    await vi.waitFor(() => { expect(revert().title).toBe("The knob already has this value"); });
    expect(setKnob.mock.calls).toEqual([["minMargin", 2, "t"]]);
    expect(value()).toBe("7");
  });

  // Two clicks before the pending state has rendered (meta#466): the button is still enabled for the second one.
  it("sends one save for two clicks in the same instant", async () => {
    const setKnob = vi.spyOn(automationService, "setKnob").mockReturnValue(new Promise(() => undefined));
    await open(me);
    const button = revert();
    act(() => {
      button.click();
      button.click();
    });
    await act(() => new Promise<void>((r) => setTimeout(r, 20)));
    expect(setKnob.mock.calls).toEqual([["minMargin", 2, "t"]]);
  });

  it("alerts a failed Revert and keeps the draft", async () => {
    vi.spyOn(automationService, "setKnob").mockRejectedValue(new Error("Knob is out of range"));
    await open(me);
    type("7");
    fireEvent.click(revert());
    expect((await screen.findByText("Knob is out of range")).closest(".lcars-alert--error")).toBeTruthy();
    expect(value()).toBe("7");
  });

  it.each([
    ["a visitor", signedOut, 3, 2, LOG_IN_REASON],
    ["an operator without planner:advise", signedIn(["fleet:control"]), 3, 2, NO_ADVISE_SCOPE_REASON],
    ["a value above the range", me, 3, 11, "11 is outside the allowed range"],
    ["a value below the range", me, 3, -1, "-1 is outside the allowed range"],
    ["the value in use", me, 3, 3, "The knob already has this value"],
  ])("is disabled for %s, with the reason, and sends nothing", async (_, who, current, from, reason) => {
    const setKnob = vi.spyOn(automationService, "setKnob");
    await open(who, current, [changed("2", "minMargin", from, 3)]);
    expect([revert().disabled, revert().title]).toEqual([true, reason]);
    fireEvent.click(revert());
    expect(setKnob).not.toHaveBeenCalled();
  });

  it("is disabled while a save is out", async () => {
    vi.spyOn(automationService, "setKnob").mockReturnValue(new Promise(() => undefined));
    await open(me);
    fireEvent.click(revert());
    await vi.waitFor(() => { expect(revert().title).toBe("Saving\u2026"); });
    expect(screen.getByRole("status").textContent).toBe("Saving\u2026");
    expect(revert().disabled).toBe(true);
  });

  it("stays shut for a second after the newest entry changes, then works", async () => {
    const setKnob = vi.spyOn(automationService, "setKnob").mockResolvedValue(knob("minMargin", "policy", 1));
    const { client } = await open(me);
    expect(revert().disabled).toBe(false);
    vi.useFakeTimers();
    try {
      await act(async () => {
        client.setQueryData(queryKeys.autopilotEvents(), [changed("3", "minMargin", 1, 3), changed("2", "minMargin", 2, 3)]);
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(reverts().map((b) => [b.disabled, b.title])).toEqual([[true, "The list just changed"], [true, "The list just changed"]]);
      fireEvent.click(revert());
      await act(() => vi.advanceTimersByTimeAsync(900));
      expect(revert().disabled).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(setKnob).not.toHaveBeenCalled();
      expect(revert().disabled).toBe(false);
      fireEvent.click(revert());
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(setKnob.mock.calls).toEqual([["minMargin", 1, "t"]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists only the picked knob's changes after another pick", async () => {
    eventsAre([changed("2", "minMargin", 2, 3), changed("3", "zz.other", 6, 3)]);
    show(me, at(3));
    await screen.findByRole("list", { name: "Changes of this knob" });
    pickRow("zz.other");
    expect(reverts().map((b) => b.textContent)).toEqual(["Revert to 6"]);
  });
});
