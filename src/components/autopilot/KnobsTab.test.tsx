import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import {
  NO_ADVISE_SCOPE_REASON,
  OperatorContext,
  SIGNED_OUT_ADVISE_REASON,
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
  vi.spyOn(automationService, "getKnobs").mockResolvedValue(knobs);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const operator = Array.isArray(who) ? signedIn(who) : who;
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <AlertBanner />
        <OperatorContext.Provider value={operator}>
          <KnobsTab />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
  return { input: () => screen.findByRole<HTMLInputElement>("spinbutton"), invalidate };
}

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

  it("renders inputs and Save disabled, with the sign-in wording, when signed out", async () => {
    const input = await show(signedOut).input();
    expect(input.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    expect(screen.getByText(SIGNED_OUT_ADVISE_REASON)).toBeTruthy();
  });

  it("says why each gated control is disabled, in its title", async () => {
    const input = await show(signedOut).input();
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(input.title).toBe(SIGNED_OUT_ADVISE_REASON);
    expect(save.title).toBe(SIGNED_OUT_ADVISE_REASON);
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

  it("lists the three classes with a count and the spec's text, Policy chosen at first", async () => {
    show(["planner:advise"], all);
    const switcher = await screen.findByRole("group", { name: "Knob class" });
    const blocks = within(switcher).getAllByRole("button");
    expect(blocks.map((b) => [b.querySelector(".lcars-autopilot-knobs__class-name")?.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["Policy", "true"],
      ["Alerts", "false"],
      ["Model priors", "false"],
    ]);
    expect(within(switcher).getByText("Fleet preferences. You and the supervisor may change them.")).toBeTruthy();
    expect(within(switcher).getByText("What counts as something being wrong. Only you may change them.")).toBeTruthy();
    expect(
      within(switcher).getByText("Assumptions used until the fleet has measured the real value. Only you may change them."),
    ).toBeTruthy();
  });

  // The inactive classes stay in the DOM (hidden), so a switch never unmounts a row.
  const shown = (name: string) => {
    const el = screen.getByText(name);
    return el.closest("[hidden]") === null;
  };

  it("shows only the chosen class's knobs", async () => {
    show(["planner:advise"], all);
    await screen.findByText("replan.debounceSeconds");
    expect([shown("replan.debounceSeconds"), shown("anomaly.shipIdleMinutes")]).toEqual([true, false]);
    fireEvent.click(screen.getByRole("button", { name: /Alerts/ }));
    expect([shown("replan.debounceSeconds"), shown("anomaly.shipIdleMinutes")]).toEqual([false, true]);
  });

  it("keeps an unsaved draft across a switch to another class and back", async () => {
    show(["planner:advise"], all);
    const input = await screen.findByRole<HTMLInputElement>("spinbutton");
    fireEvent.change(input, { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: /Alerts/ }));
    fireEvent.click(screen.getByRole("button", { name: /Policy/ }));
    expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe("7");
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
    await screen.findByText("anomaly.shipIdleMinutes");
    fireEvent.click(screen.getByRole("button", { name: /Alerts/ }));
    const timing = screen.getByRole("group", { name: "Timing" });
    expect(within(timing).getByText("reconcile.intervalMinutes")).toBeTruthy();
    expect(within(timing).getByText("How often the stored copy is checked against the game")).toBeTruthy();
    expect(within(timing).queryByText("anomaly.shipIdleMinutes")).toBeNull();
    expect(screen.getByText("anomaly.shipIdleMinutes")).toBeTruthy();
  });
});

describe("Knobs tab not at default", () => {
  it("lists every knob off its default from all three classes, even one in a hidden class", async () => {
    show(["planner:advise"], [
      knob("replan.debounceSeconds", "policy", 60, 30),
      knob("anomaly.shipIdleMinutes", "alert", 5, 5),
      knob("fuel.creditsPerUnitDistancePrior", "model", 9, 5),
    ]);
    const changed = await screen.findByRole("complementary", { name: "Knobs not at their default" });
    expect(within(changed).getByText("Not at default").nextElementSibling?.textContent).toBe("2");
    const rows = within(changed).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual(["replan.debounceSeconds60default 30 · Policy", "fuel.creditsPerUnitDistancePrior9default 5 · Model priors"]);
  });

  it("says so when every knob is at its default", async () => {
    show(["planner:advise"], mapped);
    const changed = await screen.findByRole("complementary", { name: "Knobs not at their default" });
    expect(within(changed).getByText("Every knob is at its default")).toBeTruthy();
    expect(within(changed).getByText("Not at default").nextElementSibling?.textContent).toBe("0");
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
