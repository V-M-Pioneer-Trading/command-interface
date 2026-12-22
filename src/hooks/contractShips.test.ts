import { describe, expect, it } from "vitest";
import { shipsByContract } from "./contractShips";

const task = (shipSymbol: string, contractId: string | null) => ({ shipSymbol, contractId }) as never;

describe("shipsByContract", () => {
  it("lists every ship per contract id in the read's order, and ignores tasks without a contract", () => {
    const map = shipsByContract([task("S-2", "c1"), task("S-1", null), task("S-1", "c1"), task("S-3", "c2")], "success");
    expect(map?.get("c1")).toEqual(["S-2", "S-1"]);
    expect(map?.get("c2")).toEqual(["S-3"]);
    expect(map?.get("none")).toBeUndefined();
  });
  it("a 404 (null) is answered: nobody", () => {
    expect(shipsByContract(null, "success")?.size).toBe(0);
  });
  it("pending or failed is not answered, even with old data", () => {
    expect(shipsByContract(undefined, "pending")).toBeUndefined();
    expect(shipsByContract([task("S-1", "c1")], "error")).toBeUndefined();
  });
});
