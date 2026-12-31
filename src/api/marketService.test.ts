import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, NOT_STORED_NOTE, NotStoredError } from "./client";
import { marketService } from "./marketService";

// A waypoint's market (meta#480): who is sent what, and what each failure looks like, as it was when navigation-service
// served it. The system reads are pinned by the Trading section's tests and visitorTraffic.test.tsx.
const PATH = "/api/market/v1/waypoints/X1-A-B1/market";

// openapi-fetch hands fetch a `Request`, never an `init`: read the Request.
function capture(respond: () => Response = () => new Response("{}", { headers: { "Content-Type": "application/json" } })) {
  const seen: Request[] = [];
  vi.stubGlobal("fetch", (req: Request) => {
    seen.push(req);
    return Promise.resolve(respond());
  });
  return seen;
}

const failure = async (status: number, body: BodyInit | null = null, statusText = "") => {
  const seen = capture(() => new Response(body, { status, statusText }));
  const error = await marketService.getMarket("X1-A-B1", "clerk-jwt").catch((e: unknown) => e);
  expect(seen).toHaveLength(1);
  return error;
};

afterEach(() => vi.unstubAllGlobals());

describe("marketService.getMarket (meta#480)", () => {
  it.each([null, undefined])("is one GET to market-service with no header and no query for token %s", async (token) => {
    const seen = capture();
    await marketService.getMarket("X1-A-B1", token);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe("GET");
    const url = new URL(seen[0]?.url ?? "");
    // Never `forceRefresh`: the service alone decides when a session's read goes to the game.
    expect([url.pathname, url.search]).toEqual([PATH, ""]);
    expect([...(seen[0]?.headers ?? [])]).toEqual([]);
  });

  it("sends exactly the session's Bearer header: no game credential, no priority", async () => {
    const seen = capture();
    await marketService.getMarket("X1-A-B1", "clerk-jwt");
    expect([...(seen[0]?.headers ?? [])]).toEqual([["authorization", "Bearer clerk-jwt"]]);
    expect(new URL(seen[0]?.url ?? "").search).toBe("");
  });

  it("reads a 401 as not stored", async () => {
    const error = await failure(401);
    expect(error).toBeInstanceOf(NotStoredError);
    expect(error).toMatchObject({ status: 401, message: NOT_STORED_NOTE });
  });

  it.each([
    [403, "Forbidden"],
    [404, "Not Found"],
    [503, "Service Unavailable"],
  ])("keeps a %i a failure with its status", async (status, statusText) => {
    const error = await failure(status, null, statusText);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(NotStoredError);
    expect(error).toMatchObject({ status, message: statusText });
  });

  it("shows the service's own words for a failing store", async () => {
    const error = await failure(503, JSON.stringify({ title: "x", status: 503, detail: "the store is unavailable" }));
    expect(error).toMatchObject({ status: 503, message: "the store is unavailable" });
  });
});
