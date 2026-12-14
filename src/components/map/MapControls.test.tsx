import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MapControls } from "./MapControls";

afterEach(cleanup);

const zoomOut = () => screen.getByRole<HTMLButtonElement>("button", { name: "Zoom out" });

describe("MapControls zoom out at the fit", () => {
  it("is disabled at the fit by default, as on every other map", () => {
    render(<MapControls scale={1} onZoomIn={vi.fn()} onZoomOut={vi.fn()} onReset={vi.fn()} />);
    expect(zoomOut().disabled).toBe(true);
  });

  it("stays enabled at the fit when the caller leaves the level there, and calls onZoomOut", () => {
    const onZoomOut = vi.fn();
    render(<MapControls scale={1} onZoomIn={vi.fn()} onZoomOut={onZoomOut} onReset={vi.fn()} zoomOutAtFit />);
    expect(zoomOut().disabled).toBe(false);
    fireEvent.click(zoomOut());
    expect(onZoomOut).toHaveBeenCalledTimes(1);
  });
});
