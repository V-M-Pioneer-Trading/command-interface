import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import { OperatorContext, SCOPE_FLEET_CONTROL, type Operator } from "../../context/OperatorContext";
import { agentService } from "../../api/agentService";
import type { Contract } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { healthService } from "../../api/healthService";
import { Frame } from "./Frame";

// The frame's own pieces are under test: the map and the fleet need ResizeObserver and a lot of data, and Clerk
// is replaced like in OperatorBadge.test.tsx.
vi.mock("./Overview", () => ({ Overview: () => <div>overview section</div> }));
vi.mock("../autopilot/AutopilotSection", () => ({
  AutopilotSection: ({ tab }: { tab: string }) => <div>autopilot section {tab}</div>,
}));
vi.mock("@clerk/clerk-react", () => ({
  useSignIn: () => ({ isLoaded: true, signIn: { firstFactorVerification: { status: "idle" } } }),
  useSignUp: () => ({ isLoaded: true, signUp: {}, setActive: () => undefined }),
  useUser: () => ({ user: null }),
}));

const operator: Operator = {
  isLoaded: true,
  isSignedIn: true,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (s) => s === SCOPE_FLEET_CONTROL,
};
const contract = (id: string, accepted: boolean, fulfilled: boolean) => ({ id, accepted, fulfilled }) as Contract;

beforeEach(() => {
  vi.spyOn(healthService, "checkAll").mockResolvedValue([]);
  vi.spyOn(agentService, "getAgent").mockRejectedValue(new Error("no agent"));
  vi.spyOn(agentService, "getContracts").mockResolvedValue([contract("a", true, false), contract("b", true, true)]);
  vi.spyOn(automationService, "getStatus").mockResolvedValue({ status: "disarmed", mode: null });
  vi.spyOn(automationService, "getKnobs").mockResolvedValue([]);
  vi.spyOn(automationService, "getMetricsContext").mockResolvedValue(null);
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
  window.location.hash = "#/overview";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AlertProvider>
        <OperatorContext.Provider value={operator}>
          <Frame />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );

describe("Frame Panels group", () => {
  it("is shown with the section, as Contracts (with its active count), Observability and Knobs", async () => {
    mount();
    const group = screen.getByRole("group", { name: "Panels" });
    expect(screen.getByText("overview section")).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Observability" })).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Knobs" })).toBeTruthy();
    // Only the accepted, unfulfilled contract counts.
    await within(group).findByRole("button", { name: "Contracts (1)" });
  });

  it("a click opens the panel's overlay, a second click closes it, and several stay open together", () => {
    mount();
    const group = screen.getByRole("group", { name: "Panels" });
    const block = (name: string) => within(group).getByRole("button", { name });
    expect(document.querySelector(".lcars-observability-panel")).toBeNull();

    fireEvent.click(block("Observability"));
    expect(block("Observability").getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".lcars-observability-panel")).not.toBeNull();

    fireEvent.click(block("Knobs"));
    expect(document.querySelector(".lcars-observability-panel")).not.toBeNull();
    expect(document.querySelector(".lcars-knob-editor")).not.toBeNull();

    fireEvent.click(block("Observability"));
    expect(block("Observability").getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector(".lcars-observability-panel")).toBeNull();
    expect(document.querySelector(".lcars-knob-editor")).not.toBeNull();
  });

  it("the overlays sit in the stage beside the section, not in a grid row of their own", () => {
    mount();
    fireEvent.click(within(screen.getByRole("group", { name: "Panels" })).getByRole("button", { name: "Knobs" }));
    const stage = document.querySelector(".lcars-frame__stage");
    expect(stage?.querySelector(".lcars-frame__section")).not.toBeNull();
    expect(stage?.querySelector(".lcars-knob-editor")).not.toBeNull();
    expect(document.querySelector(".lcars-frame__section .lcars-frame__panels")).toBeNull();
  });
});

describe("Frame on an autopilot route", () => {
  it.each(["status", "knobs", "model", "log"])("#/autopilot/%s lights the Autopilot block and nothing else", (tab) => {
    window.location.hash = `#/autopilot/${tab}`;
    mount();
    const lit = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(lit.map((b) => b.textContent)).toEqual(["04Autopilot"]);
    expect(screen.queryByRole("group", { name: "Panels" })).toBeNull();
    expect(screen.getByText(`autopilot section ${tab}`)).toBeTruthy();
  });
});

describe("Frame on a ship route", () => {
  it("lights no menu block and shows no Panels group", () => {
    window.location.hash = "#/ship/S-1";
    mount();
    expect(screen.queryByRole("group", { name: "Panels" })).toBeNull();
    const lit = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(lit).toEqual([]);
  });

  it("a section still lights its block and shows the Panels group", () => {
    window.location.hash = "#/overview";
    mount();
    expect(screen.getByRole("group", { name: "Panels" })).toBeTruthy();
    const lit = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(lit.map((b) => b.textContent)).toEqual(["01Overview"]);
  });
});
