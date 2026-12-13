import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertProvider } from "../../context/AlertProvider";
import { OperatorContext, SCOPE_FLEET_CONTROL, type Operator } from "../../context/OperatorContext";
import { agentService } from "../../api/agentService";
import type { Contract } from "../../api/agentService";
import { automationService } from "../../api/automationService";
import { healthService } from "../../api/healthService";
import { queryKeys } from "../../hooks/queryKeys";
import { Frame } from "./Frame";

// The frame's own pieces are under test: the map and the fleet need ResizeObserver and a lot of data, and Clerk
// is replaced like in OperatorBadge.test.tsx.
vi.mock("../overview/OverviewSection", () => ({ OverviewSection: () => <div>overview section</div> }));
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

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });

const mount = (op: Operator = operator, client: QueryClient = newClient()) =>
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <OperatorContext.Provider value={op}>
          <Frame />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );

// The answer is in the cache once the read has settled, but the menu hears of it a batch later: let both happen, so an
// assertion that nothing is drawn is made after the answer and not before it.
async function answered(client: QueryClient) {
  await waitFor(() => {
    const state = client.getQueryState(queryKeys.contracts());
    expect(state?.fetchStatus).toBe("idle");
    expect(state?.status).not.toBe("pending");
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

describe("Frame without toggle panels", () => {
  it("has no Panels group and no overlay on Overview, and the section fills the stage", () => {
    mount();
    expect(screen.getByText("overview section")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Panels" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Contracts \(/ })).toBeNull();
    const stage = document.querySelector(".lcars-frame__stage");
    expect(stage?.children).toHaveLength(1);
    expect(stage?.querySelector(".lcars-frame__section")).not.toBeNull();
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
    const client = newClient();
    mount(operator, client);
    await answered(client);
    expect(client.getQueryData(queryKeys.contracts())).toHaveLength(1);
    expect(menuBlock().textContent).toBe("06Contracts");
  });

  it("draws nothing signed out, and asks for nothing", () => {
    mount(signedOut);
    expect(menuBlock().textContent).toBe("06Contracts");
    expect(agentService.getContracts).not.toHaveBeenCalled();
  });

  it("draws nothing signed out even with running contracts still in the cache: a sign-out does not clear it", () => {
    const client = newClient();
    client.setQueryData(queryKeys.contracts(), [contract("a", true, false)]);
    mount(signedOut, client);
    expect(menuBlock().textContent).toBe("06Contracts");
    expect(agentService.getContracts).not.toHaveBeenCalled();
  });

  it("draws nothing for a failed read", async () => {
    vi.spyOn(agentService, "getContracts").mockRejectedValue(new Error("down"));
    const client = newClient();
    mount(operator, client);
    await answered(client);
    expect(client.getQueryState(queryKeys.contracts())?.status).toBe("error");
    expect(menuBlock().textContent).toBe("06Contracts");
  });

  it("draws nothing for a failed refetch, though the cache still holds a running contract", async () => {
    vi.spyOn(agentService, "getContracts").mockRejectedValue(new Error("down"));
    const client = newClient();
    client.setQueryData(queryKeys.contracts(), [contract("a", true, false)]);
    mount(operator, client);
    // Before the refetch fails the old answer is the read, and the menu counts it.
    expect(screen.getByRole("button", { name: "Contracts, 1 running" })).toBeTruthy();
    await answered(client);
    expect(client.getQueryState(queryKeys.contracts())?.status).toBe("error");
    expect(client.getQueryData(queryKeys.contracts())).toHaveLength(1);
    expect(menuBlock().textContent).toBe("06Contracts");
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
    expect(lit.map((b) => b.textContent)).toEqual(["03Autopilot"]);
    expect(screen.getByText(`autopilot section ${tab}`)).toBeTruthy();
  });
});

describe("Frame on a ship route", () => {
  it("lights no menu block", () => {
    window.location.hash = "#/ship/S-1";
    mount();
    const lit = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(lit).toEqual([]);
  });

  it("a section still lights its block", () => {
    window.location.hash = "#/overview";
    mount();
    const lit = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(lit.map((b) => b.textContent)).toEqual(["01Overview"]);
  });
});
