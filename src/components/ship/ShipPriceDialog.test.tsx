import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Ship } from "../../api/agentService";
import { ApiError } from "../../api/client";
import { automationService } from "../../api/automationService";
import { fleetService } from "../../api/fleetService";
import { OperatorContext, type Operator } from "../../context/OperatorContext";
import { ShipPriceDialog } from "./ShipPriceDialog";

const operator: Operator = { isLoaded: true, isSignedIn: true, signOut: () => Promise.resolve(), getToken: () => Promise.resolve("tok"), can: () => true };

const protoDialog = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
beforeEach(() => { protoDialog.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); }; });
afterEach(() => { delete protoDialog.showModal; cleanup(); vi.restoreAllMocks(); });

describe("ShipPriceDialog", () => {
  it("a failed price read is not sent again when the block lifts and returns while the dialog stays open", async () => {
    vi.spyOn(automationService, "getShipTasks").mockResolvedValue([]);
    const scrapPrice = vi.spyOn(fleetService, "scrapPrice").mockRejectedValue(new ApiError(500, "boom"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (blockedReason: string | null) => (
      <QueryClientProvider client={client}>
        <OperatorContext.Provider value={operator}>
          <ShipPriceDialog kind="scrap" ship={{ symbol: "S-1" } as Ship} blockedReason={blockedReason} onConfirm={() => undefined} onClose={() => undefined} />
        </OperatorContext.Provider>
      </QueryClientProvider>
    );
    const view = render(tree(null));
    await screen.findByText("Price unavailable");
    view.rerender(tree("busy"));
    view.rerender(tree(null));
    await new Promise((r) => setTimeout(r, 20));
    await waitFor(() => { expect(scrapPrice).toHaveBeenCalledTimes(1); });
  });
});
