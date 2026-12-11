import { CHIP_FONT_PX, type Crowd } from "../../../map/shipCrowds";
import { screenToLocal } from "../../../map/viewport";
import { pressKeys } from "./pressKeys";

/**
 * The far look of a crowded place (more than three ships docked or in orbit): no sprites, one block per kind of work
 * with its count, in the kind's colour. The blocks of one place are one control: a click or Enter/Space opens the
 * place's list (`CrowdList`). Without `onOpen` (a read-only map) they are plain drawing.
 *
 * A crowd is laid out in screen px round its body (`arrangeShips`), so the group is counter-scaled as a whole.
 */
export function CrowdLayer({
  crowds,
  scale,
  openWaypoint,
  onOpen,
}: {
  crowds: readonly Crowd[];
  scale: number;
  openWaypoint: string | null;
  onOpen?: (waypoint: string) => void;
}) {
  const withBlocks = crowds.filter((c) => c.blocks.length > 0);
  return (
    <g className="lcars-map__crowds">
      {withBlocks.map((crowd) => {
        const open = onOpen ? () => { onOpen(crowd.waypoint); } : undefined;
        return (
          <g
            key={crowd.waypoint}
            className={`lcars-map__crowd${open ? "" : " is-static"}`}
            transform={`translate(${String(crowd.x)}, ${String(crowd.y)}) scale(${String(screenToLocal(1, scale))})`}
            {...(open && {
              role: "button",
              tabIndex: 0,
              "aria-label": `${crowd.waypoint} · ${String(crowd.total)} ships`,
              "aria-expanded": openWaypoint === crowd.waypoint,
              onClick: (e: { stopPropagation: () => void }) => {
                e.stopPropagation();
                open();
              },
              onKeyDown: pressKeys(open),
            })}
          >
            {crowd.blocks.map((b) => (
              <g key={b.kind} className={`lcars-map__crowd-block lcars-kind-dot--${b.kind}`}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={b.h / 2} />
                <text x={b.x + b.w / 2} y={b.y + b.h / 2} dominantBaseline="central" fontSize={CHIP_FONT_PX}>
                  {b.count}
                </text>
              </g>
            ))}
          </g>
        );
      })}
    </g>
  );
}
