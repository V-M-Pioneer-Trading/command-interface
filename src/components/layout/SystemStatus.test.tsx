import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MONITORED_SERVICES, healthService } from "../../api/healthService";
import type { HealthResult } from "../../api/healthService";
import { agentService } from "../../api/agentService";
import { AlertProvider } from "../../context/AlertProvider";
import { SystemStatus } from "./SystemStatus";

const total = MONITORED_SERVICES.length;
const answer = (down: string[] = []): HealthResult[] =>
  MONITORED_SERVICES.map(({ key, label }) => ({ key, label, status: down.includes(key) ? "down" : "up" }));

const mount = (checkAll: () => Promise<HealthResult[]>) => {
  vi.spyOn(healthService, "checkAll").mockImplementation(checkAll);
  vi.spyOn(agentService, "getCopyStatus").mockResolvedValue({ lastReconciledAt: null, reconciling: false, startedAt: "2026-12-13T09:00:00Z", latestDifferenceId: 0 });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AlertProvider>
        <SystemStatus />
      </AlertProvider>
    </QueryClientProvider>,
  );
};
const trigger = () => screen.getByRole("button", { name: /services/ });

describe("SystemStatus", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("every service up: n/n, green, and the list says Up for each", async () => {
    mount(() => Promise.resolve(answer()));
    await vi.waitFor(() => { expect(trigger().textContent).toBe(`${String(total)}/${String(total)} services`); });
    expect(trigger().parentElement?.className).toContain("lcars-system-status--up");
    fireEvent.click(trigger());
    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(total);
    expect(within(list).getAllByText("Up")).toHaveLength(total);
  });

  it("one service down: red, names the first failing one, the list says Down for it", async () => {
    mount(() => Promise.resolve(answer(["fleet", "auth"])));
    await vi.waitFor(() => { expect(trigger().textContent).toBe(`${String(total - 2)}/${String(total)} services · Fleet down`); });
    expect(trigger().parentElement?.className).toContain("lcars-system-status--down");
    fireEvent.click(trigger());
    const fleet = screen.getByText("Fleet").closest("li");
    expect(fleet?.textContent).toContain("Down");
    expect(screen.getAllByText("Down")).toHaveLength(2);
  });

  it("before the first answer: grey, a dash over the total", () => {
    mount(() => new Promise(() => undefined));
    expect(trigger().textContent).toBe(`–/${String(total)} services`);
    expect(trigger().parentElement?.className).toContain("lcars-system-status--unknown");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });
});
