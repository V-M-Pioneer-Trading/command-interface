import { useId } from "react";
import { screenToLocal } from "../../../map/viewport";
import { CHIP_HEIGHT_PX, type Box } from "../../../map/shipCrowds";
import { hitRadius, meets } from "../chipPlace";
import type { LayoutNode } from "../../../map/systemLayout";
import type { Waypoint } from "../../../api/navigationService";

/**
 * A ship's chip can lie over a place's point; the press there is the place's. This draws nothing: over the ships, each
 * such point once more (its usual hit circle), cut to where the chips are. The rest of a chip picks its ship. No role and
 * no tab stop: the place's own button stays the one for the keyboard and a screen reader.
 */
export function PlaceHits({
  nodes,
  scale,
  chips,
  onSelect,
  onHover,
}: {
  nodes: readonly LayoutNode<Waypoint>[];
  scale: number;
  chips: readonly Box[];
  onSelect: (node: LayoutNode<Waypoint>) => void;
  onHover: (symbol: string | null) => void;
}) {
  const id = useId();
  const covered = nodes.flatMap((node) => {
    const r = hitRadius(node, scale);
    const point = { left: node.x - r, right: node.x + r, top: node.y - r, bottom: node.y + r };
    return chips.some((chip) => meets(chip, point)) ? [{ node, r }] : [];
  });
  if (covered.length === 0) return null;
  return (
    <g aria-hidden="true">
      <clipPath id={id}>
        {chips.map((c, i) => (
          <rect key={i} x={c.left} y={c.top} width={c.right - c.left} height={c.bottom - c.top} rx={screenToLocal(CHIP_HEIGHT_PX, scale) / 2} />
        ))}
      </clipPath>
      {covered.map(({ node, r }) => (
        <circle
          key={node.symbol}
          data-place={node.symbol}
          cx={node.x}
          cy={node.y}
          r={r}
          fill="transparent"
          style={{ cursor: "pointer" }}
          clipPath={`url(#${id})`}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(node);
          }}
          onPointerEnter={() => { onHover(node.symbol); }}
          onPointerLeave={() => { onHover(null); }}
        />
      ))}
    </g>
  );
}
