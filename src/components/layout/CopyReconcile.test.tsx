import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentService } from "../../api/agentService";
import { ApiError } from "../../api/client";
import { AlertProvider } from "../../context/AlertProvider";
import { NO_CONTROL_SCOPE_REASON, OperatorContext, SCOPE_FLEET_CONTROL, type Operator } from "../../context/OperatorContext";
import { queryKeys } from "../../hooks/queryKeys";
import { AlertBanner } from "./AlertBanner";
import { CopyReconcile } from "./CopyReconcile";

const operator = (can: boolean, signedIn = true): Operator => ({
  isLoaded: true,
  isSignedIn: signedIn,
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve("t"),
  can: (s) => can && s === SCOPE_FLEET_CONTROL,
});
const status = (over: Partial<{ lastReconciledAt: string | null; reconciling: boolean }> = {}) => ({
  lastReconciledAt: "2026-12-13T10:00:00Z" as string | null,
  reconciling: false,
  startedAt: "2026-12-13T09:00:00Z",
  latestDifferenceId: 0,
  ...over,
});

function mount(op: Operator = operator(true)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <AlertProvider>
        <AlertBanner />
        <OperatorContext.Provider value={op}>
          <CopyReconcile />
        </OperatorContext.Provider>
      </AlertProvider>
    </QueryClientProvider>,
  );
  return { invalidate };
}
const button = () => screen.getByRole<HTMLButtonElement>("button", { name: /Reconcil/ });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CopyReconcile", () => {
  it("shows when the copy was last reconciled, from one read, and sends no reconcile on mount", async () => {
    const read = vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status());
    const post = vi.spyOn(agentService, "reconcile");
    mount();
    expect(await screen.findByText(/^Last reconciled /)).toBeTruthy();
    expect(button().textContent).toBe("Reconcile with the game");
    expect(read).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled();
  });

  it("says so when it was never reconciled", async () => {
    vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status({ lastReconciledAt: null }));
    mount();
    expect(await screen.findByText("Not reconciled yet")).toBeTruthy();
  });

  it("is disabled with the reason without fleet:control, and a click sends nothing", async () => {
    vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status());
    const post = vi.spyOn(agentService, "reconcile");
    mount(operator(false));
    await screen.findByText(/^Last reconciled /);
    expect(button().disabled).toBe(true);
    expect(button().title).toBe(NO_CONTROL_SCOPE_REASON);
    expect(screen.getByText(NO_CONTROL_SCOPE_REASON)).toBeTruthy();
    fireEvent.click(button());
    expect(post).not.toHaveBeenCalled();
  });

  it("is disabled for a signed-out visitor with its own reason, and the status read (public) carries no token", async () => {
    const read = vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status());
    mount(operator(false, false));
    expect(button().disabled).toBe(true);
    expect(screen.getByText("Sign in as an operator to reconcile with the game.")).toBeTruthy();
    await waitFor(() => { expect(read).toHaveBeenCalledWith(); });
  });

  it("one press sends exactly one call, busy blocks a second, then it reads the status and the three copy reads again", async () => {
    vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status());
    let finish: (v: { lastReconciledAt: string }) => void = () => undefined;
    const post = vi.spyOn(agentService, "reconcile").mockReturnValue(new Promise((r) => { finish = r; }));
    const { invalidate } = mount();
    await screen.findByText(/^Last reconciled /);
    fireEvent.click(button());
    await waitFor(() => { expect(button().disabled).toBe(true); });
    expect(button().textContent).toBe("Reconciling…");
    fireEvent.click(button());
    fireEvent.click(button());
    expect(post).toHaveBeenCalledTimes(1);
    finish({ lastReconciledAt: "2026-12-13T11:00:00Z" });
    await waitFor(() => { expect(button().disabled).toBe(false); });
    expect(post).toHaveBeenCalledTimes(1);
    expect(invalidate.mock.calls.map(([f]) => f?.queryKey)).toEqual([
      queryKeys.copyStatus(),
      queryKeys.agent(),
      queryKeys.ships(),
      queryKeys.contracts(),
    ]);
  });

  it("a status with reconciling: true shows a line and leaves the button enabled; a press joins (one call)", async () => {
    vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status({ reconciling: true }));
    const post = vi.spyOn(agentService, "reconcile").mockResolvedValue({ lastReconciledAt: "2026-12-13T11:00:00Z" });
    mount();
    expect(await screen.findByText("A reconcile is running")).toBeTruthy();
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
  });

  it("two clicks in the same task send one call", async () => {
    vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status());
    const post = vi.spyOn(agentService, "reconcile").mockReturnValue(new Promise(() => undefined));
    mount();
    await screen.findByText(/^Last reconciled /);
    const b = button();
    act(() => { b.click(); b.click(); });
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("reads the status once and never polls it: a minute with the menu open is still one read", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const read = vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status());
      mount();
      await screen.findByText(/^Last reconciled /);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says so when the status read fails", async () => {
    vi.spyOn(agentService, "getCopyStatus").mockRejectedValue(new ApiError(503, "down"));
    mount();
    expect(await screen.findByText("Could not read when the copy was last reconciled")).toBeTruthy();
  });

  it("shows the failure message and does not retry", async () => {
    vi.spyOn(agentService, "getCopyStatus").mockResolvedValue(status());
    const post = vi.spyOn(agentService, "reconcile").mockRejectedValue(new ApiError(502, "st-gateway answered with something unreadable"));
    mount();
    await screen.findByText(/^Last reconciled /);
    fireEvent.click(button());
    expect(await screen.findByText("st-gateway answered with something unreadable")).toBeTruthy();
    await waitFor(() => { expect(button().disabled).toBe(false); });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
