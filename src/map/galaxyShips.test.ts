import { describe, expect, it } from "vitest";
import { galaxyShips } from "./galaxyShips";

const ship = (symbol: string, system: string) => ({ symbol, nav: { systemSymbol: system } });
const ORDER = ["mining", "contract", "scout", "manual", "none", "unknown"];
/** The kind of work per ship symbol, "none" for the rest: each test passes its own table. */
const kindsOf = (table: Record<string, string>) => (symbol: string) => table[symbol] ?? "none";
const noKinds = kindsOf({});

describe("galaxyShips", () => {
  it("names up to three ships in full, one under the other, in number order", () => {
    const out = galaxyShips([{ symbol: "X1-A" }], [ship("AGENT-10", "X1-A"), ship("AGENT-2", "X1-A")], noKinds, ORDER);
    expect(out).toHaveLength(1);
    expect(out[0]?.blocks).toEqual([]);
    expect(out[0]?.named.map((n) => n.symbol)).toEqual(["AGENT-2", "AGENT-10"]);
    const [first, second] = out[0]?.named ?? [];
    expect((second?.y ?? 0) > (first?.y ?? 0)).toBe(true);
    expect(first?.x).toBe(-(first?.w ?? 0) / 2);
  });

  it("draws one block per kind with its count above three ships, kinds in the given order", () => {
    const kindOf = kindsOf({ "A-1": "scout", "A-2": "mining", "A-3": "mining", "A-4": "mining", "A-5": "scout" });
    const ships = ["A-1", "A-2", "A-3", "A-4", "A-5"].map((s) => ship(s, "X1-A"));
    const [out] = galaxyShips([{ symbol: "X1-A" }], ships, kindOf, ORDER);
    expect(out?.named).toEqual([]);
    expect(out?.blocks.map((b) => [b.kind, b.count])).toEqual([["mining", 3], ["scout", 2]]);
    expect(out?.total).toBe(5);
    // A row centred on the point, no block over another.
    const [a, b] = out?.blocks ?? [];
    expect(a?.x).toBeLessThan(0);
    expect((b?.x ?? 0) >= (a?.x ?? 0) + (a?.w ?? 0)).toBe(true);
  });

  it("is three ships named and four ships a block: the boundary", () => {
    const three = galaxyShips([{ symbol: "X1-A" }], ["S-1", "S-2", "S-3"].map((s) => ship(s, "X1-A")), noKinds, ORDER)[0];
    const four = galaxyShips([{ symbol: "X1-A" }], ["S-1", "S-2", "S-3", "S-4"].map((s) => ship(s, "X1-A")), noKinds, ORDER)[0];
    expect(three?.named).toHaveLength(3);
    expect(four?.blocks).toHaveLength(1);
    expect(four?.named).toEqual([]);
  });

  it("gives a system with no point nothing, and draws nothing for a ship in a system that has none", () => {
    const out = galaxyShips([{ symbol: "X1-A" }], [ship("S-1", "X1-ELSEWHERE"), ship("S-2", "X1-A")], noKinds, ORDER);
    expect(out.map((s) => s.system)).toEqual(["X1-A"]);
    expect(out[0]?.named.map((n) => n.symbol)).toEqual(["S-2"]);
  });

  it("puts a kind the order does not know last", () => {
    const kindOf = kindsOf({ "B-1": "novel", "B-2": "novel", "B-3": "novel", "B-4": "mining" });
    const [out] = galaxyShips([{ symbol: "X1-B" }], ["B-1", "B-2", "B-3", "B-4"].map((s) => ship(s, "X1-B")), kindOf, ORDER);
    expect(out?.blocks.map((b) => b.kind)).toEqual(["mining", "novel"]);
  });

  it("is the same for any order of the systems and of the ships", () => {
    const kindOf = kindsOf({ "C-1": "mining", "C-2": "scout", "C-3": "contract", "C-4": "mining", "D-1": "scout" });
    const systems = [{ symbol: "X1-D" }, { symbol: "X1-C" }];
    const ships = [ship("C-1", "X1-C"), ship("D-1", "X1-D"), ship("C-2", "X1-C"), ship("C-3", "X1-C"), ship("C-4", "X1-C")];
    const expected = galaxyShips(systems, ships, kindOf, ORDER);
    expect(galaxyShips([...systems].reverse(), [...ships].reverse(), kindOf, ORDER)).toEqual(expected);
    expect(expected.map((s) => s.system)).toEqual(["X1-C", "X1-D"]);
  });
});
