import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Ship } from "../../api/agentService";
import { CourseDialog } from "./CourseDialog";

const ship = (symbol: string, system: string, status: "DOCKED" | "IN_ORBIT" | "IN_TRANSIT" = "DOCKED") =>
  ({ symbol, nav: { systemSymbol: system, waypointSymbol: `${system}-A1`, status, route: { destination: { symbol: `${system}-Z9` } } } }) as Ship;

const protoDialog = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
let gets: string[];
let writes: string[];

beforeEach(() => {
  protoDialog.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
  protoDialog.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); };
  gets = [];
  writes = [];
  vi.stubGlobal("fetch", (req: Request) => {
    const path = new URL(req.url).pathname;
    if (req.method !== "GET") {
      writes.push(path);
      return Promise.resolve(new Response("{}", { status: 200 }));
    }
    gets.push(path);
    const system = /systems\/([^/]+)\/waypoints/.exec(path)?.[1] ?? "";
    const body = { data: [{ symbol: `${system}-A1`, type: "PLANET", x: 0, y: 0, traits: [] }, { symbol: `${system}-A2`, type: "PLANET", x: 1, y: 1, traits: [] }] };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
  });
});
afterEach(() => {
  cleanup();
  delete protoDialog.showModal;
  delete protoDialog.close;
  vi.unstubAllGlobals();
});

const waypointGets = () => gets.filter((p) => p.endsWith("/waypoints"));

describe("set course system switch (meta#345 item 1)", () => {
  it("shows a button per system of the hand-actable ships, reads each system's stored waypoints once, recomputes who is left out, sends nothing", async () => {
    const ships = [ship("S-1", "X1-A"), ship("S-2", "X1-A"), ship("S-3", "X1-B")];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CourseDialog systems={["X1-A", "X1-B"]} ships={ships} blockedReason={undefined} onConfirm={vi.fn()} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    const group = screen.getByRole("group", { name: "System" });
    const blocks = Array.from(group.querySelectorAll("button"));
    expect(blocks.map((b) => b.textContent)).toEqual(["X1-A 2", "X1-B 1"]);
    expect(blocks[0]?.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "Set course in X1-A" })).toBeTruthy();
    await screen.findByRole("button", { name: /A2/ });
    expect(screen.getByText("S-3 left out: in another system")).toBeTruthy();

    fireEvent.click(blocks[1] as HTMLElement);
    expect(screen.getByRole("heading", { name: "Set course in X1-B" })).toBeTruthy();
    await screen.findByRole("button", { name: /A2/ });
    expect(screen.getByText("S-1 left out: in another system")).toBeTruthy();
    expect(screen.getByText("S-2 left out: in another system")).toBeTruthy();
    expect(screen.queryByText(/S-3 left out/)).toBeNull();

    fireEvent.click(blocks[0] as HTMLElement);
    fireEvent.click(blocks[1] as HTMLElement);
    fireEvent.click(blocks[0] as HTMLElement);
    await waitFor(() => { expect(screen.getByText("S-3 left out: in another system")).toBeTruthy(); });
    expect(waypointGets()).toEqual(["/api/navigation/v1/systems/X1-A/waypoints", "/api/navigation/v1/systems/X1-B/waypoints"]);
    expect(writes).toEqual([]);
  });

  it("switching drops the chosen destination", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CourseDialog systems={["X1-A", "X1-B"]} ships={[ship("S-1", "X1-A"), ship("S-2", "X1-B")]} blockedReason={undefined} onConfirm={vi.fn()} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /A2/ }));
    const confirm = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Set course \(/ });
    expect(confirm().disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "X1-B 1" }));
    expect(confirm().disabled).toBe(true);
    expect(confirm().title).toBe("Choose a destination");
  });
});
