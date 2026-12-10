import { describe, expect, it } from "vitest";
import { COMPRESSION_EXPONENT, compressRadial } from "./compress";

const pts = [
  { x: 3, y: 4, id: "a" },
  { x: -30, y: 40, id: "b" },
  { x: 0, y: -200, id: "far" },
  { x: 0, y: 0, id: "star" },
];

describe("compressRadial", () => {
  it("uses the exponent of the spec", () => {
    expect(COMPRESSION_EXPONENT).toBe(0.45);
  });

  it("draws a point at rmax * (r / rmax) ^ 0.45 and keeps the farthest where it is", () => {
    const out = compressRadial(pts);
    const rmax = 200;
    const a = out[0];
    const far = out[2];
    expect(Math.hypot(a?.x ?? NaN, a?.y ?? NaN)).toBeCloseTo(rmax * Math.pow(5 / rmax, 0.45), 9);
    expect(far?.x).toBeCloseTo(0, 9);
    expect(far?.y).toBeCloseTo(-200, 9);
  });

  it("keeps every direction (atan2 equal) and the other fields", () => {
    const out = compressRadial(pts);
    out.forEach((p, i) => {
      const was = pts[i];
      if (!was) throw new Error("length changed");
      expect(p.id).toBe(was.id);
      if (was.x !== 0 || was.y !== 0) expect(Math.atan2(p.y, p.x)).toBeCloseTo(Math.atan2(was.y, was.x), 9);
    });
  });

  it("pulls inner points outward in proportion, never inward or past rmax", () => {
    for (const [i, p] of compressRadial(pts).entries()) {
      const was = pts[i];
      if (!was) throw new Error("length changed");
      const r = Math.hypot(p.x, p.y);
      const before = Math.hypot(was.x, was.y);
      expect(r).toBeGreaterThanOrEqual(before - 1e-9);
      expect(r).toBeLessThanOrEqual(200 + 1e-9);
    }
  });

  it("does not depend on the order of the points", () => {
    const forward = compressRadial(pts);
    const backward = compressRadial([...pts].reverse()).reverse();
    expect(backward).toEqual(forward);
  });

  it("leaves the star's own point alone, never NaN", () => {
    expect(compressRadial(pts)[3]).toEqual({ x: 0, y: 0, id: "star" });
  });

  it.each([
    ["no points", []],
    ["all points at the origin", [{ x: 0, y: 0 }, { x: 0, y: 0 }]],
  ])("returns %s unchanged, without NaN", (_name, input) => {
    const out = compressRadial(input);
    expect(out).toEqual(input);
    for (const p of out) expect(Number.isNaN(p.x + p.y)).toBe(false);
  });

  it("keeps a single point where it is: it is its own farthest", () => {
    const [p] = compressRadial([{ x: 30, y: -40 }]);
    expect(p?.x).toBeCloseTo(30, 9);
    expect(p?.y).toBeCloseTo(-40, 9);
  });

  it("does not change its input", () => {
    const input = [{ x: 3, y: 4 }, { x: 30, y: 40 }];
    compressRadial(input);
    expect(input).toEqual([{ x: 3, y: 4 }, { x: 30, y: 40 }]);
  });
});
