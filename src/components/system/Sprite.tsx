import "./SystemPanels.css";

/**
 * A sprite at panel size. It draws with `<use>` from the `<symbol>` the map's own `<defs>` already holds (every
 * waypoint's and every ship family's of this system), so the sprite exists once and the panel never repeats an id.
 */
export function Sprite({ id, size = 64 }: { id: string; size?: number }) {
  return (
    <svg className="lcars-system__sprite" width={size} height={size} viewBox={`0 0 ${String(size)} ${String(size)}`} aria-hidden="true">
      <use href={`#${id}`} width={size} height={size} />
    </svg>
  );
}
