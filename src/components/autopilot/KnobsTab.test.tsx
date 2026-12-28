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
import type { Knob, KnobClass } from "../../api/automationService";
import { KnobsTab } from "./KnobsTab";

const knob = (name = "minMargin", cls: KnobClass = "policy", value = 3, def = 3): Knob =>
  ({ name, class: cls, value, min: 0, max: 10, default: def, description: "d" });

const signedIn = (scopes: string[]): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (s) => scopes.includes(s),
});
const signedOut: Operator = { ...signedIn([]), isSignedIn: false, getToken: () => Promise.resolve(null) };

function show(who: string[] | Operator, knobs: Knob[] = [knob()]) {
  const getKnobs = vi.spyOn(automationService, "getKnobs").mockResolvedValue(knobs);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const ui = (w: string[] | Operator) => (
    <QueryClientProvider client={client}>
      <AlertProvider>
        <AlertBanner />
        <OperatorContext.Provider value={Array.isArray(w) ? signedIn(w) : w}>
          <KnobsTab />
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
    as: (w: string[] | Operator) => { view.rerender(ui(w)); },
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
const picked = () => card().getByRole("heading").textContent;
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
      ["Model 1", "false"],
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
      ["fuel.creditsPerUnitDistancePrior", "9"],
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
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AlertProvider>
          <OperatorContext.Provider value={signedIn([])}>
            <KnobsTab />
          </OperatorContext.Provider>
        </AlertProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("down")).toBeTruthy();
    expect(screen.queryByText("No knobs")).toBeNull();
  });
});
