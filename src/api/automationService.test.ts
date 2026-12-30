import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { automationService } from "./automationService";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const knob = { name: "minMargin", class: "policy", value: 3, default: 3, min: 0, max: 10, description: "" };
const bodies: Record<string, unknown> = {
  status: { status: "armed", mode: "live" },
  tasks: { tasks: [{ shipSymbol: "SHIP-1", taskKind: "mining", phase: "extracting" }] },
  anomalies: { anomalies: [], events: [] },
  model: { model: { provenance: { fuel: "prior", overhead: "prior", speed: "prior", creditsPerCycle: "prior" } } },
  knobs: { knobs: [knob] },
  events: { events: [{ id: "e1", occurredAt: "2026-12-10T05:00:00Z", type: "knob_changed", detail: {} }] },
  knob: { knob },
};

// openapi-fetch hands fetch a `Request`, never an `init`: headers are read off it.
function capture(respond: () => Response = () => json({})) {
  const seen: Request[] = [];
  vi.stubGlobal("fetch", (req: Request) => {
    seen.push(req);
    return Promise.resolve(respond());
  });
  return seen;
}

afterEach(() => vi.unstubAllGlobals());

describe("automationService Authorization", () => {
  const writes: [string, (token: string) => Promise<unknown>][] = [
    ["arm", (t) => automationService.arm("live", t)],
    ["pause", (t) => automationService.pause(t)],
    ["abort", (t) => automationService.abort(t)],
    ["setKnob", (t) => automationService.setKnob("minMargin", 3, t)],
    ["replan", (t) => automationService.replan(t)],
    ["pinShip", (t) => automationService.pinShip("S-1", "mining", t)],
    ["unpinShip", (t) => automationService.unpinShip("S-1", t)],
    ["acceptContractByHand", (t) => automationService.acceptContractByHand("c-1", t)],
  ];

  it.each(writes)("%s sends the Clerk session as a Bearer token", async (_name, run) => {
    const seen = capture(() => json({ ...bodies.status as object, ...bodies.knob as object, requested: true }));
    await run("clerk-jwt");
    expect(seen[0]?.headers.get("Authorization")).toBe("Bearer clerk-jwt");
  });

  it("sends the token of each call, never one remembered from an earlier call", async () => {
    const seen = capture(() => json(bodies.status));
    await automationService.pause("first");
    await automationService.pause("second");
    expect(seen.map((r) => r.headers.get("Authorization"))).toEqual(["Bearer first", "Bearer second"]);
  });

  // Public reads must stay CORS-simple: no headers at all.
  const reads: [string, () => Promise<unknown>, unknown][] = [
    ["getStatus", () => automationService.getStatus(), bodies.status],
    ["getShipTasks", () => automationService.getShipTasks(), bodies.tasks],
    ["getAnomaliesDigest", () => automationService.getAnomaliesDigest({ windowMinutes: 30 }), bodies.anomalies],
    ["getKnobs", () => automationService.getKnobs(), bodies.knobs],
    ["getPlannerModel", () => automationService.getPlannerModel(), bodies.model],
    ["getEvents", () => automationService.getEvents(200), bodies.events],
    // Public since meta#199: the Evaluate read and the contract decisions.
    ["getEvaluation", () => automationService.getEvaluation(["S-1", "S-2"]), { evaluations: [] }],
    ["getContractDecisions", () => automationService.getContractDecisions(), { contracts: [] }],
  ];

  it.each(reads)("%s sends no headers on a public read", async (_name, run, body) => {
    const seen = capture(() => json(body));
    await run();
    expect(seen).toHaveLength(1);
    expect([...(seen[0]?.headers ?? [])]).toEqual([]);
  });
});

describe("automationService requests", () => {
  it("sends query numbers as the spec's strings and drops undefined ones", async () => {
    const seen = capture(() => json(bodies.anomalies));
    await automationService.getAnomaliesDigest({ windowMinutes: 30, eventLimit: 10 });
    const url = new URL(seen[0]?.url ?? "");
    expect(url.pathname).toBe("/api/automation/v1/anomalies/digest");
    expect(Object.fromEntries(url.searchParams)).toEqual({ windowMinutes: "30", eventLimit: "10" });
  });

  it("arm sends the mode in a JSON body, setKnob the value", async () => {
    const seen = capture(() => json({ ...(bodies.status as object), ...(bodies.knob as object) }));
    await automationService.arm("shadow", "t");
    await automationService.setKnob("minMargin", 4, "t");
    expect(seen[0]?.method).toBe("POST");
    expect(await seen[0]?.json()).toEqual({ mode: "shadow" });
    expect(seen[1]?.method).toBe("PUT");
    expect(new URL(seen[1]?.url ?? "").pathname).toBe("/api/automation/v1/planner/knobs/minMargin");
    expect(await seen[1]?.json()).toEqual({ value: 4 });
  });
});

describe("automationService events and replan", () => {
  it("getEvents sends the limit as the spec's string and returns the events, not the wrapper", async () => {
    const seen = capture(() => json(bodies.events));
    const events = await automationService.getEvents(200);
    const url = new URL(seen[0]?.url ?? "");
    expect(url.pathname).toBe("/api/automation/v1/autopilot/events");
    expect(Object.fromEntries(url.searchParams)).toEqual({ limit: "200" });
    expect(events).toEqual((bodies.events as { events: unknown[] }).events);
  });

  it("replan is a bodiless POST to the planner route", async () => {
    const seen = capture(() => json({ requested: true }));
    expect(await automationService.replan("t")).toEqual({ requested: true });
    expect(seen[0]?.method).toBe("POST");
    expect(new URL(seen[0]?.url ?? "").pathname).toBe("/api/automation/v1/planner/replan");
    expect(await seen[0]?.text()).toBe("");
  });

  it("replan returns null on 404: the route is absent without a fleet scheduler", async () => {
    capture(() => json({ error: { message: "not found" } }, 404));
    expect(await automationService.replan("t")).toBeNull();
  });

  it("replan raises ApiError with the nested message on another non-2xx", async () => {
    capture(() => json({ error: { message: "forbidden" } }, 403));
    await expect(automationService.replan("t")).rejects.toMatchObject({ status: 403, message: "forbidden" });
  });
});

describe("automationService pin and evaluation", () => {
  it("pin posts the kind in a JSON body to the ship's pin route, unpin posts bodiless", async () => {
    const seen = capture(() => json({}));
    await automationService.pinShip("S-1", "scout", "t");
    await automationService.unpinShip("S-1", "t");
    expect(seen[0]?.method).toBe("POST");
    expect(new URL(seen[0]?.url ?? "").pathname).toBe("/api/automation/v1/autopilot/ships/S-1/pin");
    expect(await seen[0]?.json()).toEqual({ kind: "scout" });
    expect(new URL(seen[1]?.url ?? "").pathname).toBe("/api/automation/v1/autopilot/ships/S-1/unpin");
    expect(await seen[1]?.text()).toBe("");
  });

  it("getEvaluation joins the symbols in one query param and returns the evaluations", async () => {
    const seen = capture(() => json({ evaluations: [{ shipSymbol: "S-1" }] }));
    expect(await automationService.getEvaluation(["S-1", "S-2"])).toEqual([{ shipSymbol: "S-1" }]);
    expect(seen).toHaveLength(1);
    const url = new URL(seen[0]?.url ?? "");
    expect(url.pathname).toBe("/api/automation/v1/planner/evaluation");
    expect(Object.fromEntries(url.searchParams)).toEqual({ ships: "S-1,S-2" });
  });
});

describe("contract decisions (meta#193)", () => {
  it("getContractDecisions reads with no header and returns the whole answer; a 404 is null", async () => {
    const seen = capture(() => json({ contracts: [{ contractId: "c-1" }] }));
    expect(await automationService.getContractDecisions()).toEqual({ contracts: [{ contractId: "c-1" }] });
    expect(new URL(seen[0]?.url ?? "").pathname).toBe("/api/automation/v1/autopilot/contracts");
    expect(seen[0]?.method).toBe("GET");
    capture(() => json({ error: { message: "not found" } }, 404));
    expect(await automationService.getContractDecisions()).toBeNull();
  });

  it("askForContract posts the ship and the stamp with the operator's token", async () => {
    const seen = capture(() => json({ contractId: "c-1" }));
    expect(await automationService.askForContract("S-1", "4", "t")).toEqual({ contractId: "c-1" });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe("POST");
    expect(new URL(seen[0]?.url ?? "").pathname).toBe("/api/automation/v1/autopilot/contracts/negotiate");
    expect(seen[0]?.headers.get("authorization")).toBe("Bearer t");
    expect(await seen[0]?.json()).toEqual({ shipSymbol: "S-1", stamp: "4" });
  });

  it("acceptContractByHand posts bodiless to the contract's accept route and returns the answer", async () => {
    const answer = { contractId: "c-1", status: "accepted", operatorAccepted: true, gameCall: true };
    const seen = capture(() => json(answer));
    expect(await automationService.acceptContractByHand("c-1", "t")).toEqual(answer);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe("POST");
    expect(new URL(seen[0]?.url ?? "").pathname).toBe("/api/automation/v1/autopilot/contracts/c-1/accept");
    expect(await seen[0]?.text()).toBe("");
  });

  it("a 409 carries its code as the error message, and the status", async () => {
    capture(() => json({ error: { message: "outcome-pending" } }, 409));
    await expect(automationService.acceptContractByHand("c-1", "t")).rejects.toMatchObject({ status: 409, message: "outcome-pending" });
  });
});

describe("automationService answers", () => {
  it("getPlannerModel returns the model, not the { model } wrapper", async () => {
    capture(() => json(bodies.model));
    expect(await automationService.getPlannerModel()).toMatchObject({ provenance: { fuel: "prior" } });
  });

  it("unwraps the ship tasks and the knobs", async () => {
    capture(() => json(bodies.tasks));
    expect(await automationService.getShipTasks()).toEqual([{ shipSymbol: "SHIP-1", taskKind: "mining", phase: "extracting" }]);
    capture(() => json(bodies.knobs));
    expect(await automationService.getKnobs()).toEqual([knob]);
  });

  const absentable: [string, () => Promise<unknown>][] = [
    ["getShipTasks", () => automationService.getShipTasks()],
    ["getAnomaliesDigest", () => automationService.getAnomaliesDigest()],
  ];

  it.each(absentable)("%s returns null on 404", async (_name, run) => {
    capture(() => json({ error: { message: "not found" } }, 404));
    expect(await run()).toBeNull();
  });

  it.each(absentable)("%s raises ApiError with the nested message on another non-2xx", async (_name, run) => {
    capture(() => json({ error: { message: "boom" } }, 500));
    await expect(run()).rejects.toMatchObject({ status: 500, message: "boom" });
    await expect(run()).rejects.toBeInstanceOf(ApiError);
  });

  it("getStatus raises ApiError with the nested message", async () => {
    capture(() => json({ error: { message: "nope" } }, 403));
    await expect(automationService.getStatus()).rejects.toMatchObject({ status: 403, message: "nope" });
  });
});
