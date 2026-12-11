import { useEffect, useRef } from "react";
import { fleetHref } from "../../routing/route";
import { numberOf, type Crowd } from "../../map/shipCrowds";
import { workKindLabel } from "../fleet/fleetView";
import { KindDot } from "../fleet/KindDot";

/** How many numbers a kind's row names before "…". */
const FIRST_NUMBERS = 5;

/**
 * The small list a crowd's blocks open: the count per kind of work, the first numbers of each, and a link to Fleet
 * filtered to the place. Plain HTML over the canvas at `x`, `y` (screen px in the canvas), like the badge tip, outside the rings and blocks: below
 * them, or above them (`above`: `y` is then its bottom edge) on the side with more free height (`crowdListAnchor`).
 * Escape or a press outside closes it (Escape hands focus back to the blocks). The link takes focus on open, so a
 * keyboard user lands in the list.
 * shortcut: the list can clip at the canvas edge (a crowd near it); upgrade by flipping or clamping it inside the canvas.
 */
export function CrowdList({
  crowd,
  x,
  y,
  above,
  onClose,
}: {
  crowd: Crowd;
  x: number;
  y: number;
  above: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const linkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    linkRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The focused link is about to unmount: hand focus back to the crowd's blocks, in this canvas.
      const blocks = [...(ref.current?.parentElement?.querySelectorAll<SVGGElement>(".lcars-map__crowd") ?? [])];
      blocks.find((g) => g.dataset.waypoint === crowd.waypoint)?.focus();
      onClose();
    };
    const onPress = (e: Event) => {
      if (!(e.target instanceof Element)) return;
      // A press on a crowd's blocks is theirs: the click that follows toggles the list, so closing here would reopen it.
      if (ref.current?.contains(e.target) || e.target.closest(".lcars-map__crowd")) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [onClose, crowd.waypoint]);

  return (
    <div
      ref={ref}
      className={`lcars-map__crowd-list${above ? " lcars-map__crowd-list--above" : ""}`}
      role="group"
      aria-label={`${crowd.waypoint} ships`}
      style={{ left: `${String(x)}px`, top: `${String(y)}px` }}
    >
      <h3 className="lcars-map__crowd-title">
        {crowd.waypoint} · {crowd.total} ships here
      </h3>
      <ul className="lcars-map__crowd-rows">
        {crowd.blocks.map((b) => {
          const numbers = b.ships.slice(0, FIRST_NUMBERS).map(numberOf).join(" · ");
          return (
            <li key={b.kind} className="lcars-map__crowd-row">
              <KindDot kind={b.kind} />
              <b>{b.count}</b> {workKindLabel(b.kind)}
              <span className="lcars-map__crowd-numbers">
                {numbers}
                {b.ships.length > FIRST_NUMBERS && " …"}
              </span>
            </li>
          );
        })}
      </ul>
      <a ref={linkRef} className="lcars-map__crowd-link" href={fleetHref(crowd.waypoint)}>
        Show these {crowd.total} in Fleet ›
      </a>
    </div>
  );
}
