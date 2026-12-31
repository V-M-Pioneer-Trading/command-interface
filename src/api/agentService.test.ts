import { afterEach, describe, expect, it, vi } from "vitest";
import { agentService } from "./agentService";
import { ApiError, NOT_STORED_NOTE, NotStoredError } from "./client";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// Installed after import on purpose: the production module graph must call the
// fetch that is current at call time (src/devMap.tsx swaps it after import).
const stubFetch = (response: () => Response = () => jsonResponse({})) => {
  const seen: Request[] = [];
  vi.stubGlobal("fetch", (req: Request) => {
    seen.push(req);
    return Promise.resolve(response());
  });
  return seen;
};

afterEach(() => vi.unstubAllGlobals());

// config.agentServiceUrl is the localhost default under test; what matters is
// that the mount "/api/agent/v1" appears once, then the route.
const MOUNT = "/api/agent/v1";

describe("agentService requests", () => {
  const cases: {
    name: string;
    run: () => Promise<unknown>;
    method: string;
    path: string;
    body?: unknown;
    /** A public read: sends no Authorization header at all (meta#199). */
    anonymous?: true;
  }[] = [
    { name: "getAgent", run: () => agentService.getAgent(), method: "GET", path: "/copy/agent", anonymous: true },
    { name: "getShips", run: () => agentService.getShips(), method: "GET", path: "/copy/ships", anonymous: true },
    { name: "getContracts", run: () => agentService.getContracts(), method: "GET", path: "/copy/contracts", anonymous: true },
    { name: "getCopyStatus", run: () => agentService.getCopyStatus(), method: "GET", path: "/copy", anonymous: true },
    // The earnings reads name their window (meta#477).
    { name: "getFleetEarnings", run: () => agentService.getFleetEarnings(), method: "GET", path: "/earnings?hours=24", anonymous: true },
    { name: "getRouteEarnings", run: () => agentService.getRouteEarnings("6h"), method: "GET", path: "/earnings/routes?window=6h", anonymous: true },
    { name: "getShipEarnings", run: () => agentService.getShipEarnings(), method: "GET", path: "/earnings/ships?hours=6", anonymous: true },
    { name: "getContractEarnings", run: () => agentService.getContractEarnings(), method: "GET", path: "/earnings/contracts", anonymous: true },
    { name: "reconcile", run: () => agentService.reconcile("t"), method: "POST", path: "/copy/reconcile" },
    {
      name: "acceptContract",
      run: () => agentService.acceptContract("c1", "t"),
      method: "POST",
      path: "/contracts/c1/accept",
    },
    {
      name: "fulfillContract",
      run: () => agentService.fulfillContract("c1", "t"),
      method: "POST",
      path: "/contracts/c1/fulfill",
    },
    {
      name: "purchaseCargo",
      run: () => agentService.purchaseCargo("S-1", "IRON_ORE", 5, "t"),
      method: "POST",
      path: "/ships/S-1/purchase",
      body: { symbol: "IRON_ORE", units: 5 },
    },
    {
      name: "sell",
      run: () => agentService.sell("S-1", "IRON_ORE", 5, "t"),
      method: "POST",
      path: "/ships/S-1/sell",
      body: { symbol: "IRON_ORE", units: 5 },
    },
    {
      name: "purchaseShip",
      run: () => agentService.purchaseShip("SHIP_MINING_DRONE", "X1-A-B1", "t"),
      method: "POST",
      path: "/ships/purchase",
      body: { shipType: "SHIP_MINING_DRONE", waypointSymbol: "X1-A-B1" },
    },
  ];

  it.each(cases)("$name: method, url, bearer, body", async ({ run, method, path, body, anonymous }) => {
    const seen = stubFetch();
    await run();
    expect(seen).toHaveLength(1);
    const req = seen[0];
    if (!req) throw new Error("no request was made");
    const url = new URL(req.url);
    expect(`${url.pathname}${url.search}`).toBe(`${MOUNT}${path}`);
    expect(req.method).toBe(method);
    if (anonymous) expect([...req.headers.keys()]).toEqual([]);
    else expect(req.headers.get("Authorization")).toBe("Bearer t");
    if (body === undefined) {
      expect(await req.text()).toBe("");
      expect(req.headers.has("Content-Type")).toBe(false);
    } else {
      expect(JSON.parse(await req.text())).toEqual(body);
      expect(req.headers.get("Content-Type")).toContain("application/json");
    }
  });

  it("does not remember a token between calls", async () => {
    const seen = stubFetch();
    await agentService.acceptContract("c1", "first");
    await agentService.acceptContract("c1", "second");
    await agentService.acceptContract("c1", null);
    expect(seen.map((r) => r.headers.get("Authorization"))).toEqual(["Bearer first", "Bearer second", null]);
  });
});

describe("agentService answers", () => {
  it("throws ApiError from a flat, message or nested error body, else statusText", async () => {
    const attempt = async (res: Response) => {
      stubFetch(() => res);
      return agentService.getAgent().catch((e: unknown) => e);
    };
    expect(await attempt(jsonResponse({ error: "flat" }, 403))).toEqual(new ApiError(403, "flat"));
    expect(await attempt(jsonResponse({ message: "msg" }, 400))).toEqual(new ApiError(400, "msg"));
    expect(await attempt(jsonResponse({ error: { message: "nested" } }, 409))).toEqual(
      new ApiError(409, "nested"),
    );
    const err = await attempt(new Response(null, { status: 504, statusText: "Gateway Timeout" }));
    expect(err).toEqual(new ApiError(504, "Gateway Timeout"));
    expect(err).toMatchObject({ status: 504 });
  });
});

// meta#297: nothing in the UI reads the game through agent-service's old live routes any more. The reads are
// `/copy/...`; only the write routes (`ships/purchase`, `ships/{s}/purchase|sell`, `contracts/{id}/accept|fulfill`) remain.
// A route name is "live" with any terminator after it (quote, backtick, slash, question mark, end of line).
const LIVE_READ = /\/api\/agent\/v1\/(agent|ships|contracts|current-agent)(?![\w-])/;
const WRITE_ROUTE = /ships\/purchase|\{shipSymbol\}\/(purchase|sell)|\{contractId\}\/(accept|fulfill)/;
const COMMENT = /^\s*(\*|\/\/|\/\*)/;
const liveReadLines = (text: string): string[] =>
  text.split("\n").filter((l) => LIVE_READ.test(l) && !COMMENT.test(l) && !WRITE_ROUTE.test(l));

describe("agentService old live read routes", () => {
  const sources = import.meta.glob(["../**/*.{ts,tsx}", "!../generated/**", "!../**/*.test.*"], { query: "?raw", import: "default", eager: true });

  it("are called by no source file", () => {
    const hits = Object.entries(sources).flatMap(([file, text]) => liveReadLines(String(text)).map((l) => `${file}: ${l.trim()}`));
    expect(hits).toEqual([]);
  });

  it("only agentService.ts and healthService.ts use config.agentServiceUrl (no fetch on it elsewhere)", () => {
    const users = Object.entries(sources).filter(([, text]) => String(text).includes("agentServiceUrl")).map(([file]) => file);
    expect(users.filter((f) => !/\/(config|agentService|healthService)\.ts$/.test(f))).toEqual([]);
  });

  // The checker itself: red for each way a live read can be written.
  it.each([
    ["backtick", "client.GET(`/api/agent/v1/ships`, x)"],
    ["double quote", 'fetch("/api/agent/v1/contracts")'],
    ["single quote", "fetch('/api/agent/v1/ships')"],
    ["query string", "fetch(`/api/agent/v1/ships?x=1`)"],
    ["a path below it", "client.GET(`/api/agent/v1/ships/{shipSymbol}`)"],
    ["end of line", "const p = \"/api/agent/v1/current-agent"],
    ["agent", "'/api/agent/v1/agent'"],
  ])("the guard catches a live read written with a %s", (_, line) => {
    expect(liveReadLines(line)).toHaveLength(1);
  });

  it.each([
    "client.POST(`/api/agent/v1/ships/purchase`)",
    "client.POST(`/api/agent/v1/ships/{shipSymbol}/sell`)",
    "client.GET(`/api/agent/v1/copy/ships`)",
    " * a comment about /api/agent/v1/ships",
  ])("the guard lets %s through", (line) => {
    expect(liveReadLines(line)).toHaveLength(0);
  });
});

describe("agentService copy reads with no copy yet (meta#199)", () => {
  const reads: [string, () => Promise<unknown>][] = [
    ["getAgent", () => agentService.getAgent()],
    ["getShips", () => agentService.getShips()],
    ["getContracts", () => agentService.getContracts()],
    ["getCopyStatus", () => agentService.getCopyStatus()],
  ];

  it.each(reads)("%s: a 503 is a NotStoredError, one neutral note, still an ApiError with its status", async (_n, run) => {
    stubFetch(() => new Response(null, { status: 503, statusText: "Service Unavailable", headers: { "Retry-After": "5" } }));
    const err = await run().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotStoredError);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 503, message: NOT_STORED_NOTE });
  });

  it.each(reads)("%s: any other failure stays a plain ApiError", async (_n, run) => {
    stubFetch(() => new Response(null, { status: 500, statusText: "Server Error" }));
    const err = await run().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).not.toBeInstanceOf(NotStoredError);
  });
});
