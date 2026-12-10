import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { AlertBanner } from "../layout/AlertBanner";
import { automationService } from "../../api/automationService";
import type { Knob } from "../../api/automationService";
import { KnobEditor } from "./KnobEditor";

const knob: Knob = { name: "minMargin", value: 3, min: 0, max: 10, default: 3, class: "policy", description: "d" };

const signedIn = (scopes: string[]): Operator => ({
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (s) => scopes.includes(s),
});
const signedOut: Operator = { ...signedIn([]), isSignedIn: false, getToken: () => Promise.resolve(null) };

function show(who: string[] | Operator) {
  vi.spyOn(automationService, "getKnobs").mockResolvedValue([knob]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const operator = Array.isArray(who) ? signedIn(who) : who;
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <AlertBanner />
        <OperatorContext.Provider value={operator}>
          <KnobEditor onClose={() => undefined} />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
  return screen.findByRole<HTMLInputElement>("spinbutton");
}

describe("KnobEditor scope gating", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("lets planner:advise without fleet:control edit", async () => {
    const input = await show(["planner:advise"]);
    expect(input.disabled).toBe(false);
    expect(screen.queryByText(/read-only/)).toBeNull();
  });

  it("is read-only with fleet:control alone", async () => {
    const input = await show(["fleet:control"]);
    expect(input.disabled).toBe(true);
    expect(screen.getByText("This account has no planner:advise scope. Values are read-only.")).toBeTruthy();
  });

  it("renders inputs and Save disabled, with the sign-in wording, when signed out", async () => {
    const input = await show(signedOut);
    expect(input.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    expect(screen.getByText("Sign in as an operator to change knob values.")).toBeTruthy();
  });

  it("saves with planner:advise: setKnob gets the name, the value and the session token", async () => {
    const setKnob = vi.spyOn(automationService, "setKnob").mockResolvedValue({ ...knob, value: 5 });
    const input = await show(["planner:advise"]);
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => { expect(setKnob).toHaveBeenCalledWith("minMargin", 5, "t"); });
  });

  it("tells the operator when a save fails", async () => {
    vi.spyOn(automationService, "setKnob").mockRejectedValue(new Error("Knob is out of range"));
    const input = await show(["planner:advise"]);
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByText("Knob is out of range")).closest(".lcars-alert--error")).toBeTruthy();
  });
});
