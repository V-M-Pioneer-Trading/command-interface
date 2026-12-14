import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import {
  IDENTITY_VIEW,
  MIN_SCALE,
  ZOOM_STEP,
  clampPan,
  panBy,
  panIntoView,
  refitView,
  zoomAt,
  zoomCentered,
  type Fit,
  type View,
} from "../map/viewport";

// Two separate thresholds on purpose. The first only drives the grab/grabbing
// cursor, so it can be twitchy. The second decides whether the click that ends
// a gesture gets swallowed — a click where the mouse shifts a few pixels is
// still a click, and suppressing it makes the map feel broken.
const DRAG_CURSOR_THRESHOLD = 4;
const CLICK_SUPPRESS_THRESHOLD = 10;
const KEY_PAN_STEP = 48;
/**
 * A zoom-out past the fit needs this long without any zoom before it: one gesture leaves the map level, and a burst of
 * wheel events (or a held key) that ran from a zoomed-in view down to the fit cannot carry on past it.
 */
export const ZOOM_OUT_QUIET_MS = 400;

/**
 * React binding for the pure viewport math: wheel zoom, drag pan, keyboard, and
 * a re-clamp whenever the container resizes (with the `fit` of the layout, a resize keeps the point at the centre). Holds no knowledge of what's being
 * drawn — the map passes container px in and gets a {scale, tx, ty} back.
 */
export function useMapViewport({
  width,
  height,
  fit,
  onZoomOutPastFit,
}: {
  width: number;
  height: number;
  fit?: Fit;
  /**
   * Opt-in: a zoom-out gesture (wheel with deltaY > 0, the zoom-out button, the `-` key) at the fitted view calls this
   * instead of doing nothing. It fires only when the view was already at the fit and no zoom happened in the last
   * `ZOOM_OUT_QUIET_MS`. Held in a ref, so a listener bound once never calls a stale one.
   */
  onZoomOutPastFit?: () => void;
}) {
  const [view, setView] = useState<View>(IDENTITY_VIEW);
  const [isDragging, setIsDragging] = useState(false);
  const [node, setNode] = useState<SVGSVGElement | null>(null);
  const svgRef = useCallback((el: SVGSVGElement | null) => { setNode(el); }, []);

  // Only the container size is mirrored into a ref. The view itself is always
  // updated functionally — several zoom or pan events can fire between two
  // renders (held key, fast wheel, repeated clicks) and reading a snapshot
  // would make all but the last one a no-op.
  const sizeRef = useRef({ width, height });
  sizeRef.current = { width, height };
  // The scale as last rendered, the callback, and when a zoom last happened: refs, never read inside a `setView`
  // updater (updaters run twice in StrictMode, and this one has a side effect).
  const scaleRef = useRef(view.scale);
  scaleRef.current = view.scale;
  const pastFitRef = useRef(onZoomOutPastFit);
  pastFitRef.current = onZoomOutPastFit;
  const zoomedAt = useRef(0);
  /** Every zoom-out asks first, and the call records the zoom time (the quiet period counts from it). True = at the fit with the opt-in: it left the map level or was swallowed as part of a burst, so nothing zooms. */
  const takeZoomOutAtFit = useCallback((): boolean => {
    const now = Date.now();
    const quiet = now - zoomedAt.current >= ZOOM_OUT_QUIET_MS;
    zoomedAt.current = now;
    if (!pastFitRef.current || scaleRef.current > MIN_SCALE) return false;
    if (quiet) pastFitRef.current();
    return true;
  }, []);
  const zoomedNow = useCallback(() => { zoomedAt.current = Date.now(); }, []);
  // `moved` is the gesture's travel distance. It lives in the ref, not in
  // state, because the click that ends a gesture is dispatched before React has
  // necessarily re-rendered — reading a state value there would be stale.
  const drag = useRef({
    active: false,
    captured: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: 0,
  });

  // Resizing changes how far the content can be panned, and where the layout puts everything. Settled while
  // rendering, when the size differs from the one last settled for: React re-renders at once with the new view,
  // before anything is painted. The point under the container's centre stays under it (`refitView`, scale kept);
  // from a size of 0 (the first measure) or without a fit there is nothing to keep, and the view is only clamped.
  const [settledFor, setSettledFor] = useState({ width, height, fit });
  if (settledFor.width !== width || settledFor.height !== height || settledFor.fit !== fit) {
    const from = settledFor;
    setSettledFor({ width, height, fit });
    if (from.width !== width || from.height !== height) {
      const fromFit = from.width > 0 && from.height > 0 ? from.fit : undefined;
      setView((v) => {
        const moved = fromFit && fit ? refitView(v, fromFit, fit) : v;
        return { ...moved, ...clampPan(moved.tx, moved.ty, moved.scale, width, height) };
      });
    }
  }

  const toLocal = useCallback(
    (clientX: number, clientY: number) => {
      if (!node) return { x: 0, y: 0 };
      const rect = node.getBoundingClientRect();
      const fx = rect.width ? sizeRef.current.width / rect.width : 1;
      const fy = rect.height ? sizeRef.current.height / rect.height : 1;
      return { x: (clientX - rect.left) * fx, y: (clientY - rect.top) * fy };
    },
    [node],
  );

  // Native listener with { passive: false } — React's onWheel can't preventDefault.
  useEffect(() => {
    if (!node) return undefined;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      // A sideways swipe or a shift-scroll has no vertical delta: it is no zoom, and never leaves the level.
      if (e.deltaY === 0) return;
      if (e.deltaY > 0 && takeZoomOutAtFit()) return;
      zoomedNow();
      const { width: w, height: h } = sizeRef.current;
      const { x, y } = toLocal(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
      setView((v) => zoomAt(v, x, y, factor, w, h));
    }
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => { node.removeEventListener("wheel", onWheel); };
  }, [node, toLocal, takeZoomOutAtFit, zoomedNow]);

  const zoomBy = useCallback((factor: number) => {
    if (factor < 1 && takeZoomOutAtFit()) return;
    zoomedNow();
    const { width: w, height: h } = sizeRef.current;
    setView((v) => zoomCentered(v, factor, w, h));
  }, [takeZoomOutAtFit, zoomedNow]);

  const reset = useCallback(() => { setView(IDENTITY_VIEW); }, []);

  // The least pan that brings a base-space point into view, `margin` px inside the edge; a point on screen moves nothing.
  const revealPoint = useCallback((x: number, y: number, margin: number) => {
    const { width: w, height: h } = sizeRef.current;
    setView((v) => panIntoView(v, x, y, margin, w, h));
  }, []);

  function onPointerDown(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    // Deliberately no setPointerCapture here. Capturing to the <svg> on every
    // press retargets pointerup to the <svg>, and `click` fires at the nearest
    // common ancestor of the pointerdown and pointerup targets — so a click on
    // a waypoint was delivered to the <svg>, which treats it as "clicked empty
    // space" and clears the pick. Capture is taken lazily in onPointerMove
    // once the gesture is unambiguously a pan.
    drag.current = {
      active: true,
      captured: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: 0,
    };
    setIsDragging(false);
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    if (!drag.current.active) return;
    // Without capture from the first press, a button released outside the map
    // never delivers pointerup here, and the drag would stick — the next
    // hover would pan. `buttons === 0` means it was let go somewhere else.
    if (e.buttons === 0) {
      endDrag();
      return;
    }
    const { width: w, height: h } = sizeRef.current;
    const { x: lx, y: ly } = toLocal(e.clientX, e.clientY);
    const { x: px, y: py } = toLocal(drag.current.lastX, drag.current.lastY);
    drag.current.lastX = e.clientX;
    drag.current.lastY = e.clientY;
    drag.current.moved = Math.hypot(e.clientX - drag.current.startX, e.clientY - drag.current.startY);
    if (drag.current.moved > DRAG_CURSOR_THRESHOLD) setIsDragging(true);

    // Capture keeps a pan tracking once the pointer leaves the map, but it also
    // retargets the closing click to the <svg>. Taking it at exactly the
    // click-suppression threshold keeps those two facts compatible: any gesture
    // that captures is one whose click we were going to discard anyway.
    if (!drag.current.captured && drag.current.moved > CLICK_SUPPRESS_THRESHOLD) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current.captured = true;
      } catch {
        /* no live pointer to capture; panning still works while over the map */
      }
    }

    setView((v) => panBy(v, lx - px, ly - py, w, h));
  }

  // Ends the gesture but deliberately leaves `moved` alone — the click that
  // follows still needs it to decide whether it was a pan.
  function endDrag(e?: PointerEvent<SVGSVGElement>) {
    if (drag.current.captured && e) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* capture already released */
      }
    }
    drag.current.captured = false;
    drag.current.active = false;
    // Reset here rather than in the click handler: a drag that ends without a
    // click (released off-target) would otherwise leave the cursor stuck.
    setIsDragging(false);
  }

  function onPointerUp(e: PointerEvent<SVGSVGElement>) {
    if (!drag.current.active) return;
    endDrag(e);
  }

  // Capture can be lost without a pointerup reaching us (alt-tab, OS gesture
  // takeover) — without this, drag.current.active would stay stuck true.
  function onLostPointerCapture() {
    drag.current.active = false;
    drag.current.captured = false;
    setIsDragging(false);
  }

  // Swallow only the click that ends a real pan, so it doesn't clear the
  // pick. `moved` is reset on every pointerdown, so a suppressed drag can
  // never leak into the next click.
  function onClickCapture(e: MouseEvent<SVGSVGElement>) {
    const dragged = drag.current.moved > CLICK_SUPPRESS_THRESHOLD;
    drag.current.moved = 0;
    if (dragged) e.stopPropagation();
  }

  function onKeyDown(e: KeyboardEvent<SVGSVGElement>) {
    const { width: w, height: h } = sizeRef.current;
    const step = KEY_PAN_STEP;
    switch (e.key) {
      case "ArrowLeft":
        setView((v) => panBy(v, step, 0, w, h));
        break;
      case "ArrowRight":
        setView((v) => panBy(v, -step, 0, w, h));
        break;
      case "ArrowUp":
        setView((v) => panBy(v, 0, step, w, h));
        break;
      case "ArrowDown":
        setView((v) => panBy(v, 0, -step, w, h));
        break;
      case "+":
      case "=":
        zoomedNow();
        setView((v) => zoomCentered(v, ZOOM_STEP, w, h));
        break;
      case "-":
      case "_":
        if (!takeZoomOutAtFit()) {
          zoomedNow();
          setView((v) => zoomCentered(v, 1 / ZOOM_STEP, w, h));
        }
        break;
      case "0":
        setView(IDENTITY_VIEW);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  return {
    view,
    isDragging,
    svgRef,
    zoomBy,
    reset,
    revealPoint,
    bind: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onLostPointerCapture,
      onClickCapture,
      onKeyDown,
    },
  };
}
