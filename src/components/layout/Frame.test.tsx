import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
vi.mock("../contracts/ContractsSection", () => ({ ContractsSection: () => <div>contracts section</div> }));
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
const contract = (id: string, accepted: boolean, fulfilled: boolean, deadline = "2099-01-03T00:00:00Z"): Contract => ({
  id,
  factionSymbol: "COSMIC",
  type: "PROCUREMENT",
  accepted,
  fulfilled,
  expiration: "2099-01-02T00:00:00Z",
  deadlineToAccept: "2099-01-01T00:00:00Z",
  terms: { deadline, payment: { onAccepted: 1, onFulfilled: 2 }, deliver: null },
});

beforeEach(() => {
  vi.spyOn(healthService, "checkAll").mockResolvedValue([]);
  vi.spyOn(agentService, "getAgent").mockRejectedValue(new Error("no agent"));
  vi.spyOn(agentService, "getContracts").mockResolvedValue([contract("a", true, false), contract("b", true, true)]);
  vi.spyOn(automationService, "getStatus").mockResolvedValue({ status: "disarmed", mode: null });
  vi.spyOn(automationService, "getMetricsContext").mockResolvedValue(null);
  vi.spyOn(automationService, "getAnomaliesDigest").mockResolvedValue(null);
  window.location.hash = "#/overview";
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const signedOut: Operator = { ...operator, isSignedIn: false, getToken: () => Promise.resolve(null), can: () => false };

const menuBlock = () => within(screen.getByRole("navigation", { name: "Sections" })).getByRole<HTMLButtonElement>("button", { name: /Contracts/ });

const mount = (op: Operator = operator) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AlertProvider>
        <OperatorContext.Provider value={op}>
          <Frame />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );

describe("Frame Panels group", () => {
  it("is shown with the section, as Contracts (with its active count) alone", async () => {
    mount();
    const group = screen.getByRole("group", { name: "Panels" });
    expect(screen.getByText("overview section")).toBeTruthy();
    // Only the accepted, unfulfilled contract counts.
    await within(group).findByRole("button", { name: "Contracts (1)" });
    expect(within(group).getAllByRole("button")).toHaveLength(1);
  });

  it("a click opens the panel's overlay and a second click closes it", () => {
    mount();
    const group = screen.getByRole("group", { name: "Panels" });
    const block = () => within(group).getByRole("button", { name: /Contracts/ });
    expect(document.querySelector(".lcars-contracts-panel")).toBeNull();

    fireEvent.click(block());
    expect(block().getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".lcars-contracts-panel")).not.toBeNull();

    fireEvent.click(block());
    expect(block().getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector(".lcars-contracts-panel")).toBeNull();
  });

  it("the overlay sits in the stage beside the section, not in a grid row of its own", () => {
    mount();
    fireEvent.click(within(screen.getByRole("group", { name: "Panels" })).getByRole("button", { name: /Contracts/ }));
    const stage = document.querySelector(".lcars-frame__stage");
    expect(stage?.querySelector(".lcars-frame__section")).not.toBeNull();
    expect(stage?.querySelector(".lcars-contracts-panel")).not.toBeNull();
    expect(document.querySelector(".lcars-frame__section .lcars-frame__panels")).toBeNull();
  });
});

describe("Frame menu count of running contracts", () => {
  it.each(["#/overview", "#/autopilot/status", "#/ship/S-1", "#/contracts"])("names it on %s", async (hash) => {
    window.location.hash = hash;
    mount();
    // Only the accepted, unfulfilled contract whose deadline is not past is running.
    expect(await screen.findByRole("button", { name: "Contracts, 1 running" })).toBeTruthy();
  });

  it("draws nothing at 0: an accepted contract past its deadline is not running", async () => {
    vi.spyOn(agentService, "getContracts").mockResolvedValue([contract("a", true, false, "2000-01-01T00:00:00Z")]);
    mount();
    await waitFor(() => { expect(agentService.getContracts).toHaveBeenCalled(); });
    expect(menuBlock().textContent).toBe("07Contracts");
  });

  it("draws nothing signed out, and asks for nothing", () => {
    mount(signedOut);
    expect(menuBlock().textContent).toBe("07Contracts");
    expect(agentService.getContracts).not.toHaveBeenCalled();
  });

  it("draws nothing for a failed read: an unknown is not a 0", async () => {
    vi.spyOn(agentService, "getContracts").mockRejectedValue(new Error("down"));
    mount();
    await waitFor(() => { expect(agentService.getContracts).toHaveBeenCalled(); });
    expect(menuBlock().textContent).toBe("07Contracts");
  });

  it("lights Contracts, enabled, at #/contracts", () => {
    window.location.hash = "#/contracts";
    mount();
    const block = menuBlock();
    expect(block.disabled).toBe(false);
    expect(block.getAttribute("aria-current")).toBe("page");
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
