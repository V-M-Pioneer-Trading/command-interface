import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, WriteTimeoutError } from "./client";
import { WRITE_TIMEOUT_MS, bearer, serviceClient, unwrap, unwrapOrNull } from "./serviceClient";
import type { paths } from "../generated/agent-service";

const PROD_URL = "https://spacetraders.radomskyi.com/api/agent/v1";

const jsonResponse = (body: unknown, status = 200, statusText = "") =>
  new Response(JSON.stringify(body), { status, statusText, headers: { "Content-Type": "application/json" } });

// The stub is installed per test, after the module graph has loaded: a client
// that captured `fetch` at creation would never see it.
const stubFetch = (response: () => Response) => {
  const seen: Request[] = [];
  vi.stubGlobal("fetch", (req: Request) => {
    seen.push(req);
    return Promise.resolve(response());
  });
  return seen;
};

afterEach(() => vi.unstubAllGlobals());

describe("serviceClient", () => {
  it("keeps the mount exactly once: origin of the service URL plus the spec's absolute path", async () => {
    const seen = stubFetch(() => jsonResponse([]));
    await serviceClient<paths>(PROD_URL).GET("/api/agent/v1/copy/ships");
    expect(seen[0]?.url).toBe("https://spacetraders.radomskyi.com/api/agent/v1/copy/ships");
  });

  it("resolves a relative service URL against the page instead of throwing", async () => {
    const seen = stubFetch(() => jsonResponse([]));
    expect(() => serviceClient<paths>("/api/agent/v1")).not.toThrow();
    await serviceClient<paths>("/api/agent/v1").GET("/api/agent/v1/copy/ships");
    expect(seen[0]?.url).toBe(`${globalThis.location.origin}/api/agent/v1/copy/ships`);
  });

  it("calls the fetch that is current at call time", async () => {
    const client = serviceClient<paths>(PROD_URL);
    const seen = stubFetch(() => jsonResponse([]));
    await client.GET("/api/agent/v1/copy/ships");
    expect(seen).toHaveLength(1);
  });

  it("sends no Authorization unless the call adds one", async () => {
    const seen = stubFetch(() => jsonResponse([]));
    await serviceClient<paths>(PROD_URL).GET("/api/agent/v1/copy/ships");
    expect(seen[0]?.headers.has("Authorization")).toBe(false);
  });
});

describe("bearer", () => {
  it("is empty without a token", () => {
    expect(bearer(null)).toEqual({});
    expect(bearer(undefined)).toEqual({});
    expect(bearer("")).toEqual({});
  });

  it("carries the token for that call only", async () => {
    const seen = stubFetch(() => jsonResponse([]));
    const client = serviceClient<paths>(PROD_URL);
    await client.GET("/api/agent/v1/copy/ships", bearer("tok-1"));
    await client.GET("/api/agent/v1/copy/ships", bearer(null));
    expect(seen[0]?.headers.get("Authorization")).toBe("Bearer tok-1");
    expect(seen[1]?.headers.has("Authorization")).toBe(false);
  });
});

describe("unwrap", () => {
  const call = () => serviceClient<paths>(PROD_URL).GET("/api/agent/v1/copy/ships");

  it("returns the body", async () => {
    stubFetch(() => jsonResponse([{ symbol: "S-1" }]));
    await expect(unwrap(call())).resolves.toEqual([{ symbol: "S-1" }]);
  });

  it("returns a literal JSON null as null", async () => {
    stubFetch(() => jsonResponse(null));
    await expect(unwrap(call())).resolves.toBeNull();
  });

  it("throws ApiError with the flat error message", async () => {
    stubFetch(() => jsonResponse({ error: "no session" }, 401, "Unauthorized"));
    const err: unknown = await unwrap(call()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, message: "no session" });
  });

  it("uses a plain-text body as the message", async () => {
    stubFetch(() => new Response("upstream down", { status: 502, statusText: "Bad Gateway" }));
    await expect(unwrap(call())).rejects.toMatchObject({ status: 502, message: "upstream down" });
  });

  it("falls back to statusText for an empty error body", async () => {
    stubFetch(() => new Response(null, { status: 503, statusText: "Service Unavailable" }));
    await expect(unwrap(call())).rejects.toMatchObject({ status: 503, message: "Service Unavailable" });
  });
});

describe("unwrapOrNull", () => {
  const call = () => serviceClient<paths>(PROD_URL).GET("/api/agent/v1/copy/ships");

  it("returns the body on 2xx", async () => {
    stubFetch(() => jsonResponse([{ symbol: "S-1" }]));
    await expect(unwrapOrNull(call(), 404)).resolves.toEqual([{ symbol: "S-1" }]);
  });

  it("returns null on 404, whatever the body", async () => {
    stubFetch(() => jsonResponse({ error: { message: "gone" } }, 404));
    await expect(unwrapOrNull(call(), 404)).resolves.toBeNull();
    stubFetch(() => new Response("404 page not found\n", { status: 404 }));
    await expect(unwrapOrNull(call(), 404)).resolves.toBeNull();
  });

  it("returns null on 204 when the call names 204 as absent", async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    await expect(unwrapOrNull(call(), 204)).resolves.toBeNull();
  });

  it("throws ApiError for another non-2xx, in both error body shapes", async () => {
    stubFetch(() => jsonResponse({ error: { message: "nested" } }, 500));
    await expect(unwrapOrNull(call(), 404)).rejects.toMatchObject({ status: 500, message: "nested" });
    stubFetch(() => jsonResponse({ error: "flat" }, 401));
    await expect(unwrapOrNull(call(), 404)).rejects.toMatchObject({ status: 401, message: "flat" });
  });
});

describe("write timeout (meta#345 item 3)", () => {
  afterEach(() => vi.useRealTimers());

  it("a read gets fetch with no second argument and no timer", async () => {
    const args: unknown[][] = [];
    vi.stubGlobal("fetch", (...a: unknown[]) => {
      args.push(a);
      return Promise.resolve(jsonResponse([]));
    });
    await serviceClient<paths>(PROD_URL).GET("/api/agent/v1/copy/ships");
    expect(args[0]).toHaveLength(1);
  });

  it("a write gets a signal as the second fetch argument", async () => {
    const args: unknown[][] = [];
    vi.stubGlobal("fetch", (...a: unknown[]) => {
      args.push(a);
      return Promise.resolve(jsonResponse({}));
    });
    await serviceClient<paths>(PROD_URL).POST("/api/agent/v1/copy/reconcile");
    expect((args[0]?.[1] as { signal?: unknown } | undefined)?.signal).toBeInstanceOf(AbortSignal);
  });

  it("a hung write rejects with WriteTimeoutError after WRITE_TIMEOUT_MS, calls fetch once and aborts it", async () => {
    vi.useFakeTimers();
    let calls = 0;
    let signal: AbortSignal | undefined;
    vi.stubGlobal("fetch", (_req: Request, init?: { signal?: AbortSignal }) => {
      calls += 1;
      signal = init?.signal;
      return new Promise<Response>(() => undefined);
    });
    const outcome = serviceClient<paths>(PROD_URL)
      .POST("/api/agent/v1/copy/reconcile")
      .then(
        () => "resolved",
        (err: unknown) => err,
      );
    await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const err = await outcome;
    expect(err).toBeInstanceOf(WriteTimeoutError);
    expect((err as Error).message).toBe("no answer; the action may still have gone through");
    expect(signal?.aborted).toBe(true);
    expect(calls).toBe(1);
  });

  it("a write that answers in time clears its timer", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse({})));
    await serviceClient<paths>(PROD_URL).POST("/api/agent/v1/copy/reconcile");
    expect(vi.getTimerCount()).toBe(0);
  });
});
