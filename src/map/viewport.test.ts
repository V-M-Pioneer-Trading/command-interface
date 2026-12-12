import { describe, expect, it } from "vitest";
import {
  MAX_SCALE,
  clampPan,
  computeBounds,
  computeFit,
  iconScreenSize,
  panBy,
  panIntoView,
  project,
  refitView,
  zoomAt,
} from "./viewport";

const SIZE = { width: 400, height: 300 };

describe("computeFit", () => {
  it("fits to the tighter axis of a non-square container", () => {
    const fit = computeFit({ minX: -10, maxX: 10, minY: -10, maxY: 10 }, 400, 300, 50);
    // 300px of drawable width vs 200px of drawable height over a span of 20.
    expect(fit.k).toBe(10);
    expect(project(fit, 0, 0)).toEqual({ x: 200, y: 150 });
  });

  it("centres a degenerate system instead of dividing by zero", () => {
    const fit = computeFit({ minX: 5, maxX: 5, minY: 5, maxY: 5 }, 400, 300, 20);
    expect(Number.isFinite(fit.k)).toBe(true);
    expect(project(fit, 5, 5)).toEqual({ x: 200, y: 150 });
  });

  it("survives a container that has not been measured yet", () => {
    const fit = computeFit(computeBounds([]), 0, 0, 44);
    expect(Number.isFinite(fit.k)).toBe(true);
  });
});

describe("zoomAt", () => {
  it("keeps the point under the cursor pinned", () => {
    const start = { scale: 1, tx: 0, ty: 0 };
    const cursor = { x: 100, y: 90 };
    const next = zoomAt(start, cursor.x, cursor.y, 2, SIZE.width, SIZE.height);

    const baseUnderCursor = {
      x: (cursor.x - start.tx) / start.scale,
      y: (cursor.y - start.ty) / start.scale,
    };
    expect(baseUnderCursor.x * next.scale + next.tx).toBeCloseTo(cursor.x, 6);
    expect(baseUnderCursor.y * next.scale + next.ty).toBeCloseTo(cursor.y, 6);
  });

  it("never exceeds the scale bounds", () => {
    let view = { scale: 1, tx: 0, ty: 0 };
    for (let i = 0; i < 50; i += 1) view = zoomAt(view, 10, 10, 2, SIZE.width, SIZE.height);
    expect(view.scale).toBe(MAX_SCALE);

    for (let i = 0; i < 50; i += 1) view = zoomAt(view, 10, 10, 0.5, SIZE.width, SIZE.height);
    expect(view.scale).toBe(1);
  });
});

describe("clampPan", () => {
  it("pins panning at fit-to-system zoom", () => {
    expect(clampPan(120, -80, 1, SIZE.width, SIZE.height)).toEqual({ tx: 0, ty: 0 });
  });

  it("keeps content covering the container when zoomed in", () => {
    expect(clampPan(50, 50, 2, SIZE.width, SIZE.height)).toEqual({ tx: 0, ty: 0 });
    expect(clampPan(-9999, -9999, 2, SIZE.width, SIZE.height)).toEqual({ tx: -400, ty: -300 });
  });

  it("is applied by panBy", () => {
    const view = panBy({ scale: 1, tx: 0, ty: 0 }, 100, 100, SIZE.width, SIZE.height);
    expect(view).toEqual({ scale: 1, tx: 0, ty: 0 });
  });
});

describe("panIntoView", () => {
  // 4x, panned off-centre: the screen shows base x in [100, 200], y in [75, 150].
  const VIEW = { scale: 4, tx: -400, ty: -300 };
  const MARGIN = 20;
  const screenOf = (v: { scale: number; tx: number; ty: number }, x: number, y: number) => ({ x: x * v.scale + v.tx, y: y * v.scale + v.ty });

  it("returns the same view for a point already on screen, also one inside the margin", () => {
    expect(panIntoView(VIEW, 150, 110, MARGIN, SIZE.width, SIZE.height)).toBe(VIEW);
    expect(panIntoView(VIEW, 101, 76, MARGIN, SIZE.width, SIZE.height)).toBe(VIEW);
  });

  it.each([
    ["left", 50, 110, { x: MARGIN, y: 140 }],
    ["right", 260, 110, { x: SIZE.width - MARGIN, y: 140 }],
    ["top", 150, 30, { x: 200, y: MARGIN }],
    ["bottom", 150, 200, { x: 200, y: SIZE.height - MARGIN }],
  ])("shifts the least to bring a point off the %s side in at the margin, scale unchanged", (_side, x, y, expected) => {
    const view = panIntoView(VIEW, x, y, MARGIN, SIZE.width, SIZE.height);
    expect(view.scale).toBe(4);
    const at = screenOf(view, x, y);
    expect(at.x).toBeCloseTo(expected.x, 6);
    expect(at.y).toBeCloseTo(expected.y, 6);
  });

  it("brings a point off a corner in on both axes", () => {
    const view = panIntoView(VIEW, 10, 290, MARGIN, SIZE.width, SIZE.height);
    expect(screenOf(view, 10, 290)).toEqual({ x: MARGIN, y: SIZE.height - MARGIN });
  });

  it("still respects the pan clamp near the content's edge", () => {
    // Base x 2 would want tx = 12 > 0; the clamp keeps the content covering the container.
    const view = panIntoView(VIEW, 2, 110, MARGIN, SIZE.width, SIZE.height);
    expect(view.tx).toBe(0);
    expect(view.ty).toBe(VIEW.ty);
  });

  it("caps the margin at half the container side", () => {
    const view = panIntoView(VIEW, 50, 50, 1000, 100, 60);
    expect(screenOf(view, 50, 50)).toEqual({ x: 50, y: 30 });
  });
});

describe("refitView", () => {
  const bounds = { minX: -100, maxX: 100, minY: -50, maxY: 50 };
  const wide = computeFit(bounds, 800, 400, 20);
  const narrow = computeFit(bounds, 500, 400, 20);
  // The world point under the container's centre, from a view and the fit it was made for.
  const centreOf = (view: { scale: number; tx: number; ty: number }, fit: typeof wide) => ({
    x: fit.cx + ((fit.width / 2 - view.tx) / view.scale - fit.width / 2) / fit.k,
    y: fit.cy + ((fit.height / 2 - view.ty) / view.scale - fit.height / 2) / fit.k,
  });

  it("keeps the world point under the centre and the scale when the container narrows and widens again", () => {
    const view = { scale: 4, tx: -900, ty: -500 };
    const before = centreOf(view, wide);
    const narrowed = refitView(view, wide, narrow);
    expect(narrowed.scale).toBe(4);
    const after = centreOf(narrowed, narrow);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    const back = centreOf(refitView(narrowed, narrow, wide), wide);
    expect(back.x).toBeCloseTo(before.x, 6);
  });

  it("returns the same pan for the same fit, and a clamped one when the centre cannot be kept", () => {
    const view = { scale: 2, tx: -300, ty: -100 };
    expect(refitView(view, wide, wide)).toEqual(view);
    // At scale 1 there is nothing to pan to: both offsets pin to 0.
    expect(refitView({ scale: 1, tx: 0, ty: 0 }, wide, narrow)).toEqual({ scale: 1, tx: 0, ty: 0 });
    // Near an edge the centre cannot be kept: the pan stays inside the content.
    const edge = refitView({ scale: 2, tx: 0, ty: 0 }, wide, narrow);
    expect(edge.tx).toBeLessThanOrEqual(0);
    expect(edge.tx).toBeGreaterThanOrEqual(narrow.width * (1 - 2));
  });
});

describe("iconScreenSize", () => {
  it("grows sub-linearly so zoom separates crowded waypoints", () => {
    const base = 24;
    expect(iconScreenSize(base, 1)).toBe(base);
    expect(iconScreenSize(base, MAX_SCALE)).toBeGreaterThan(base);

    // The whole point: spacing scales linearly, icons don't, so the net
    // separation gain at max zoom is close to an order of magnitude.
    const iconGrowth = iconScreenSize(base, MAX_SCALE) / base;
    expect(iconGrowth).toBeLessThan(3);
    expect(MAX_SCALE / iconGrowth).toBeGreaterThan(10);
  });
});
