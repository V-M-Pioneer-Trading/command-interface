import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import { LOG_IN_REASON, OperatorContext, SCOPE_FLEET_CONTROL, type Operator } from "../../context/OperatorContext";
import { automationService } from "../../api/automationService";
import type { Anomaly, AutopilotSnapshot, CalibratedModel, Knob } from "../../api/automationService";
import { AutopilotButton } from "./AutopilotButton";
import { agentService } from "../../api/agentService";
import { fleetEarnings } from "../../testing/earnings";

const signedIn: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (s) => s === SCOPE_FLEET_CONTROL,
};
const signedOut: Operator = { ...signedIn, isSignedIn: false, getToken: () => Promise.resolve(null), can: () => false };
const noScope: Operator = { ...signedIn, can: () => false };

type Provenance = CalibratedModel["provenance"];
const knob = (value: number): Knob =>
  ({ name: "credit.reserveFloor", class: "policy", value, default: 10000, min: 0, max: 1e6, description: "" });
const model = (assumed: number): CalibratedModel => {
  const p = (i: number) => (i < assumed ? "prior" : "measured");
  const provenance = { fuel: p(0), overhead: p(1), speed: p(2), creditsPerCycle: p(3) } as Provenance;
  return { provenance } as CalibratedModel;
};
// The spec types `type` as the eight emitted names; these tests also feed names it does not list, which the UI handles on purpose.
const anomaly = (dedupeKey: string, id = dedupeKey): Anomaly =>
  ({ id, type: "x" as Anomaly["type"], dedupeKey, detectedAt: "", detail: {}, deliveredAt: null, deliveryAttempts: 0, acknowledgement: null });

const snap = (status: AutopilotSnapshot["status"], mode: AutopilotSnapshot["mode"]) => ({ status, mode }) as AutopilotSnapshot;

/** Stubs every read the button and its dialog make; returns the spies. */
function stubReads(over: { status?: AutopilotSnapshot | Promise<AutopilotSnapshot>; floor?: number | "fail"; assumed?: number | "fail";
  digest?: string[] | null | "fail"; rollups?: number[] | null } = {}) {
  const { status = snap("disarmed", null), floor = 10000, assumed = 0, digest = [], rollups = [] } = over;
  return {
    getStatus: vi.spyOn(automationService, "getStatus").mockImplementation(() => Promise.resolve(status)),
    getKnobs: vi.spyOn(automationService, "getKnobs").mockImplementation(() =>
      floor === "fail" ? Promise.reject(new Error("down")) : Promise.resolve([knob(floor)]),
    ),
    getPlannerModel: vi.spyOn(automationService, "getPlannerModel").mockImplementation(() =>
      assumed === "fail" ? Promise.reject(new Error("down")) : Promise.resolve(model(assumed)),
    ),
    getAnomaliesDigest: vi.spyOn(automationService, "getAnomaliesDigest").mockImplementation(() =>
      digest === "fail"
        ? Promise.reject(new Error("down"))
        : Promise.resolve(digest === null ? null : { anomalies: digest.map((k, i) => anomaly(k, String(i))), events: [] }),
    ),
    getFleetEarnings: vi.spyOn(agentService, "getFleetEarnings").mockImplementation(() => Promise.resolve(fleetEarnings(rollups === null ? [[false, null]] : rollups.length === 0 ? [[false, 0]] : rollups.map((net): [boolean, number] => [true, net]), {}, rollups === null ? null : undefined))),
    arm: vi.spyOn(automationService, "arm").mockResolvedValue(snap("armed", "live")),
    pause: vi.spyOn(automationService, "pause").mockResolvedValue(snap("paused", "live")),
    abort: vi.spyOn(automationService, "abort").mockResolvedValue(snap("aborted", "live")),
  };
}

let client: QueryClient;

function mount(operator: Operator = signedIn) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={operator}>
          <AutopilotButton />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
}

const trigger = () => {
  const el = document.querySelector<HTMLButtonElement>(".lcars-autopilot__trigger");
  if (!el) throw new Error("no autopilot trigger");
  return el;
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const open = async (label: string) => {
  await vi.waitFor(() => { expect(trigger().textContent).toContain(label); });
  fireEvent.click(trigger());
};
const menuActions = () =>
  [...document.querySelectorAll(".lcars-autopilot__action")].map((b) => b.textContent);

const protoDialog = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
const nativeShow = protoDialog.showModal;
const nativeClose = protoDialog.close;
beforeEach(() => {
  // jsdom has no showModal and hides a <dialog> without `open`: stand in for the two methods the app calls.
  protoDialog.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  protoDialog.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (nativeShow) protoDialog.showModal = nativeShow;
  else delete protoDialog.showModal;
  if (nativeClose) protoDialog.close = nativeClose;
  else delete protoDialog.close;
});

describe("AutopilotButton states", () => {
  it.each([
    [snap("disarmed", null), "Autopilot · off", ["Arm…"]],
    [snap("armed", "shadow"), "Autopilot · shadow", ["Go live…", "Pause", "Abort"]],
    [snap("armed", "live"), "Autopilot · armed", ["To shadow", "Pause", "Abort"]],
    [snap("paused", "live"), "Autopilot · paused", ["Resume", "To shadow", "Abort"]],
    [snap("paused", "shadow"), "Autopilot · paused", ["Resume", "Abort"]],
    [snap("aborted", "live"), "Autopilot · aborted", ["Arm…"]],
  ])("%j: button %s, menu actions %j", async (status, label, actions) => {
    stubReads({ status });
    mount();
    await open(label);
    expect(menuActions()).toEqual(actions);
  });

  it("is grey with a dash and offers no action before the status arrives", () => {
    stubReads({ status: new Promise(() => undefined) });
    mount();
    expect(trigger().textContent).toContain("Autopilot · –");
    fireEvent.click(trigger());
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(menuActions()).toEqual([]);
  });

  it("a paused status with no mode offers Arm… and Abort, no Resume", async () => {
    stubReads({ status: snap("paused", null) });
    mount();
    await open("paused");
    expect(menuActions()).toEqual(["Arm…", "Abort"]);
  });

  it("the page link goes to the Status tab and closes the menu", async () => {
    stubReads();
    mount();
    await open("off");
    const link = screen.getByRole<HTMLAnchorElement>("link", { name: "Open the autopilot page ›" });
    expect(link.getAttribute("href")).toBe("#/autopilot/status");
    fireEvent.click(link);
    expect(screen.queryByRole("link", { name: "Open the autopilot page ›" })).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("AutopilotButton menu facts", () => {
  it("shows the newest hour's credits per hour and the distinct open problems", async () => {
    stubReads({ rollups: [1234.4, 99], digest: ["a", "a", "b"] });
    mount();
    await open("off");
    await vi.waitFor(() => { expect(screen.getByText(`${(1234).toLocaleString()} cr/h`)).toBeTruthy(); });
    expect(screen.getByText("Open problems").nextElementSibling?.textContent).toBe("2");
  });

  it.each([
    ["nothing covered", { rollups: [], digest: null }],
    ["no ledger", { rollups: null, digest: null }],
    ["failed reads", { rollups: null, digest: "fail" as const }],
  ])("reads “—” for earnings and problems on %s", async (_name, over) => {
    const spies = stubReads(over);
    mount();
    await open("off");
    await vi.waitFor(() => { expect(spies.getAnomaliesDigest).toHaveBeenCalled(); });
    const dds = [...document.querySelectorAll(".lcars-autopilot__facts dd")].map((d) => d.textContent);
    expect(dds.filter((d) => d === "—")).toEqual(["—", "—"]);
  });

  it("reads “—” again when a refetch fails after an answer, not the old number", async () => {
    const spies = stubReads({ rollups: [1234.4], digest: ["a"] });
    mount();
    await open("off");
    await vi.waitFor(() => { expect(screen.getByText(`${(1234).toLocaleString()} cr/h`)).toBeTruthy(); });
    spies.getFleetEarnings.mockRejectedValue(new Error("down"));
    spies.getAnomaliesDigest.mockRejectedValue(new Error("down"));
    await act(() => client.refetchQueries());
    await vi.waitFor(() => {
      const dds = [...document.querySelectorAll(".lcars-autopilot__facts dd")].map((d) => d.textContent);
      expect(dds).toEqual(["—", "—"]);
    });
  });

  it("reads nothing for the menu while it is closed", async () => {
    const spies = stubReads();
    mount();
    await vi.waitFor(() => { expect(spies.getStatus).toHaveBeenCalled(); });
    expect(spies.getFleetEarnings).not.toHaveBeenCalled();
    expect(spies.getAnomaliesDigest).not.toHaveBeenCalled();
  });
});

describe("AutopilotButton dialog and single clicks", () => {
  it("Arm… sends nothing, opens the dialog on Shadow; confirm arms shadow", async () => {
    const spies = stubReads();
    mount();
    await open("off");
    fireEvent.click(button("Arm…"));
    const dialog = screen.getByRole("dialog");
    expect(spies.arm).not.toHaveBeenCalled();
    expect(within(dialog).getByRole<HTMLInputElement>("radio", { name: /Shadow/ }).checked).toBe(true);
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(within(dialog).getByRole("button", { name: "Arm shadow" }));
    await vi.waitFor(() => { expect(spies.arm).toHaveBeenCalledWith("shadow", "t"); });
    await vi.waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(document.activeElement).toBe(trigger());
  });

  it("Go live… opens on Live; confirm arms live", async () => {
    const spies = stubReads({ status: snap("armed", "shadow") });
    mount();
    await open("shadow");
    fireEvent.click(button("Go live…"));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole<HTMLInputElement>("radio", { name: /Live/ }).checked).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Arm live" }));
    await vi.waitFor(() => { expect(spies.arm).toHaveBeenCalledWith("live", "t"); });
  });

  it("the confirm button names the choice", async () => {
    stubReads();
    mount();
    await open("off");
    fireEvent.click(button("Arm…"));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Arm shadow" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: /Live/ }));
    expect(within(dialog).getByRole("button", { name: "Arm live" })).toBeTruthy();
  });

  it("Cancel and Escape close the dialog and send nothing", async () => {
    const spies = stubReads();
    mount();
    await open("off");
    fireEvent.click(button("Arm…"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(trigger());
    fireEvent.click(button("Arm…"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(spies.arm).not.toHaveBeenCalled();
  });

  it("Pause and Abort send on the first click and keep the menu open", async () => {
    const spies = stubReads({ status: snap("armed", "live") });
    mount();
    await open("armed");
    fireEvent.click(button("Pause"));
    await vi.waitFor(() => { expect(spies.pause).toHaveBeenCalledWith("t"); });
    await vi.waitFor(() => { expect(button("Abort").disabled).toBe(false); });
    fireEvent.click(button("Abort"));
    await vi.waitFor(() => { expect(spies.abort).toHaveBeenCalledWith("t"); });
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
  });

  it.each(["shadow", "live"] as const)("Resume arms again in the status's mode (%s), on one click", async (mode) => {
    const spies = stubReads({ status: snap("paused", mode) });
    mount();
    await open("paused");
    fireEvent.click(button("Resume"));
    await vi.waitFor(() => { expect(spies.arm).toHaveBeenCalledWith(mode, "t"); });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["armed", "armed"],
    ["paused", "paused"],
  ] as const)("To shadow from %s live arms shadow on one click, without a dialog, and the menu shows Armed · shadow", async (status, label) => {
    const spies = stubReads({ status: snap(status, "live") });
    spies.getStatus.mockImplementationOnce(() => Promise.resolve(snap(status, "live"))).mockImplementation(() => Promise.resolve(snap("armed", "shadow")));
    mount();
    await open(label);
    fireEvent.click(button("To shadow"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => { expect(screen.getByText("Armed · shadow")).toBeTruthy(); });
    expect(spies.arm.mock.calls).toEqual([["shadow", "t"]]);
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
  });

  // Regression guard (carried over from the old autopilot panel): the invalidation is returned, so the mutation stays
  // pending until the status refetch lands; a second click cannot hit a stale status.
  it("keeps Pause disabled until the status refetch resolves", async () => {
    let finishRefetch: (s: AutopilotSnapshot) => void = () => undefined;
    const spies = stubReads({ status: snap("armed", "live") });
    spies.getStatus
      .mockImplementationOnce(() => Promise.resolve(snap("armed", "live")))
      .mockImplementationOnce(() => new Promise<AutopilotSnapshot>((r) => { finishRefetch = r; }));
    mount();
    await open("armed");
    const pause = button("Pause");
    await vi.waitFor(() => { expect(pause.disabled).toBe(false); });

    fireEvent.click(pause);
    await vi.waitFor(() => { expect(spies.getStatus).toHaveBeenCalledTimes(2); });
    expect(pause.disabled).toBe(true);
    expect(button("Abort").disabled).toBe(true);

    await act(async () => { finishRefetch(snap("paused", "live")); await Promise.resolve(); });
    await vi.waitFor(() => { expect(menuActions()).toEqual(["Resume", "To shadow", "Abort"]); });
    expect(button("Resume").disabled).toBe(false);
  });

  it("disables the dialog's confirm while a request is pending, and stays open with the error on failure", async () => {
    const spies = stubReads();
    let fail: (e: Error) => void = () => undefined;
    spies.arm.mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    mount();
    await open("off");
    fireEvent.click(button("Arm…"));
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Arm shadow" });
    fireEvent.click(confirm);
    await vi.waitFor(() => { expect(confirm.disabled).toBe(true); });

    await act(async () => { fail(new Error("Armed state conflict")); await Promise.resolve(); });
    await vi.waitFor(() => { expect(confirm.disabled).toBe(false); });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(within(dialog).getByRole("alert").textContent).toBe("Armed state conflict");
  });
});

describe("AutopilotButton dialog error", () => {
  it("a failed arm shows its message in that dialog only: reopening starts clean", async () => {
    const spies = stubReads();
    spies.arm.mockRejectedValue(new Error("Armed state conflict"));
    mount();
    await open("off");
    fireEvent.click(button("Arm…"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Arm shadow" }));
    await vi.waitFor(() => { expect(within(screen.getByRole("dialog")).getByRole("alert")).toBeTruthy(); });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));

    fireEvent.click(trigger());
    fireEvent.click(button("Arm…"));
    expect(within(screen.getByRole("dialog")).queryByRole("alert")).toBeNull();
  });
});

describe("AutopilotButton busy across the dialog", () => {
  it("closing the dialog while the arm is in flight keeps every action disabled and sends no second arm", async () => {
    const spies = stubReads({ status: snap("armed", "shadow") });
    let finish: (s: AutopilotSnapshot) => void = () => undefined;
    spies.arm.mockImplementation(() => new Promise<AutopilotSnapshot>((r) => { finish = r; }));
    mount();
    await open("shadow");
    fireEvent.click(button("Go live…"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Arm live" }));
    await vi.waitFor(() => { expect(spies.arm).toHaveBeenCalledTimes(1); });

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(trigger());
    for (const name of ["Go live…", "Pause", "Abort"]) expect(button(name).disabled).toBe(true);
    fireEvent.click(button("Go live…"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(spies.arm).toHaveBeenCalledTimes(1);

    await act(async () => { finish(snap("armed", "live")); await Promise.resolve(); });
    await vi.waitFor(() => { expect(button("Pause").disabled).toBe(false); });
  });
});

describe("AutopilotButton gating", () => {
  it("signed out: the menu opens, every action is disabled with the reason, the reason is shown", async () => {
    const spies = stubReads({ status: snap("armed", "shadow") });
    mount(signedOut);
    await open("shadow");
    const reason = LOG_IN_REASON;
    expect(screen.getByText(reason)).toBeTruthy();
    for (const name of ["Go live…", "Pause", "Abort"]) {
      expect(button(name).disabled).toBe(true);
      expect(button(name).title).toBe(reason);
      fireEvent.click(button(name));
    }
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(spies.pause).not.toHaveBeenCalled();
  });

  it("signed in without fleet:control: the other reason", async () => {
    stubReads({ status: snap("disarmed", null) });
    mount(noScope);
    await open("off");
    const reason = "This account has no fleet:control scope. Controls are read-only.";
    expect(screen.getByText(reason)).toBeTruthy();
    expect(button("Arm…").disabled).toBe(true);
    expect(button("Arm…").title).toBe(reason);
  });

  it("shows the scope reason while the status is still unknown", () => {
    stubReads({ status: new Promise(() => undefined) });
    mount(signedOut);
    fireEvent.click(trigger());
    expect(screen.getByText(LOG_IN_REASON)).toBeTruthy();
  });
});

describe("AutopilotButton dialog warnings (Live only, read from data)", () => {
  const openLive = async (over: Parameters<typeof stubReads>[0]) => {
    const spies = stubReads({ status: snap("armed", "shadow"), ...over });
    mount();
    await open("shadow");
    fireEvent.click(button("Go live…"));
    return { spies, dialog: screen.getByRole("dialog") };
  };
  const warningsText = (dialog: HTMLElement) => dialog.querySelector(".lcars-arm-dialog__warnings")?.textContent ?? "";

  it("reserve floor: line when the knob is 0, absent otherwise, 'could not check' when the read failed", async () => {
    let { dialog } = await openLive({ floor: 0 });
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("Reserve floor is off (credit.reserveFloor = 0)"); });
    cleanup();
    ({ dialog } = await openLive({ floor: 5000, assumed: 0, digest: [] }));
    await vi.waitFor(() => { expect(dialog.querySelector(".lcars-arm-dialog__warnings")).toBeNull(); });
    cleanup();
    ({ dialog } = await openLive({ floor: "fail" }));
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("Could not check reserve floor"); });
    expect(warningsText(dialog)).not.toContain("Reserve floor is off");
  });

  it.each([
    [4, "All 4 planner beliefs are still assumed"],
    [2, "2 of 4 planner beliefs are still assumed"],
    [1, "1 of 4 planner beliefs are still assumed"],
  ])("planner beliefs: %i assumed -> %s", async (assumed, line) => {
    const { dialog } = await openLive({ assumed });
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain(line); });
  });

  it("a read that is still pending says 'could not check' for each of the three, and never blocks Arm", async () => {
    const spies = stubReads({ status: snap("armed", "shadow") });
    for (const read of [spies.getKnobs, spies.getPlannerModel, spies.getAnomaliesDigest]) {
      read.mockImplementation(() => new Promise<never>(() => undefined));
    }
    mount();
    await open("shadow");
    fireEvent.click(button("Go live…"));
    const dialog = screen.getByRole("dialog");
    await vi.waitFor(() => { expect(spies.getAnomaliesDigest).toHaveBeenCalled(); });
    expect(warningsText(dialog)).toContain("Could not check reserve floor");
    expect(warningsText(dialog)).toContain("Could not check planner beliefs");
    expect(warningsText(dialog)).toContain("Could not check open problems");
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Arm live" }).disabled).toBe(false);
  });

  it("failed reads do not block Arm either", async () => {
    const { dialog } = await openLive({ floor: "fail", assumed: "fail", digest: "fail" });
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("Could not check open problems"); });
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Arm live" }).disabled).toBe(false);
  });

  it("planner beliefs: none assumed -> no line; a failed read -> 'could not check'", async () => {
    let { dialog } = await openLive({ assumed: 0 });
    await vi.waitFor(() => { expect(dialog.querySelector(".lcars-arm-dialog__warnings")).toBeNull(); });
    cleanup();
    ({ dialog } = await openLive({ assumed: "fail" }));
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("Could not check planner beliefs"); });
  });

  it("open problems: distinct dedupeKeys counted, none -> no line, failed or null -> 'could not check'", async () => {
    let { dialog } = await openLive({ digest: ["a", "a", "b"] });
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("2 open problems"); });
    cleanup();
    ({ dialog } = await openLive({ digest: ["a", "a"] }));
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("1 open problem"); });
    expect(warningsText(dialog)).not.toContain("problems");
    cleanup();
    ({ dialog } = await openLive({ digest: "fail" }));
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("Could not check open problems"); });
    cleanup();
    ({ dialog } = await openLive({ digest: null }));
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("Could not check open problems"); });
  });

  it("is hidden for Shadow and its reads are not made until Live is chosen", async () => {
    const spies = stubReads({ floor: 0, assumed: 4, digest: ["a"] });
    mount();
    await open("off");
    fireEvent.click(button("Arm…"));
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector(".lcars-arm-dialog__warnings")).toBeNull();
    expect(spies.getKnobs).not.toHaveBeenCalled();
    expect(spies.getPlannerModel).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("radio", { name: /Live/ }));
    await vi.waitFor(() => { expect(warningsText(dialog)).toContain("Reserve floor is off"); });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Shadow/ }));
    expect(dialog.querySelector(".lcars-arm-dialog__warnings")).toBeNull();
  });
});
