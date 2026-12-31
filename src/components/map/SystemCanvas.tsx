import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useElementSize } from "../../hooks/useElementSize";
import { useAnimationClock } from "../../hooks/useAnimationClock";
import { useMapViewport } from "../../hooks/useMapViewport";
import { ZOOM_STEP, iconScreenSize, project } from "../../map/viewport";
import { cardAnchor } from "../../map/cardAnchor";
import { MAP_FIT_PADDING, buildSystemLayout, placeShips, remainingFlight } from "../../map/systemLayout";
import { CROWD_PICKED_PX, NEAR_SCALE, arrangeShips, crowdListAnchor, drawsBig, parkedWaypoint } from "../../map/shipCrowds";
import { isLabelVisible } from "../../map/labelVisibility";
import { waypointBaseSize } from "../../map/sprites/registry";
import { mapSpriteIds } from "../../map/spriteIds";
import { starSpriteId } from "../../map/sprites/stars";
import { BADGE_LABEL, shipDrawing } from "../../map/sprites/ships";
import { activeRingSymbol } from "../../map/activeRing";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import { PlaceHits } from "./layers/PlaceHits";
import { SpriteDefs } from "./SpriteDefs";
import { blockBoxes, chipBox, labelBoxes, placeChips, raisedChips } from "./chipPlace";
import { MapControls } from "./MapControls";
import { OrbitRingLayer } from "./layers/OrbitRingLayer";
import { StarLayer } from "./layers/StarLayer";
import { TransitPathLayer, type Transit } from "./layers/TransitPathLayer";
import { CourseLayer } from "./layers/CourseLayer";
import { WaypointLayer } from "./layers/WaypointLayer";
import { ShipChips, ShipHulls, ShipLayer } from "./layers/ShipLayer";
import { CrowdLayer } from "./layers/CrowdLayer";
import { CrowdList } from "./CrowdList";
import { LabelLayer } from "./layers/LabelLayer";
import type { BadgeTip } from "./badgeTip";
import "./SystemCanvas.css";

/** Room between a place's drawn body and its card, px. */
const CARD_MARGIN_PX = 14;

/** A body's drawn radius at zoom 1, in base units. Injected into the layout modules so they stay free of sprite metrics. */
const bodyRadius = (node: { type: string }) => waypointBaseSize(node.type) / 2;

/** The lines under each label, for the room chips leave them: a seller under construction has both. */
function withSellers(construction: ReadonlyMap<string, string> | undefined, sellers: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const lines = new Map(construction);
  for (const [symbol, words] of sellers) lines.set(symbol, [lines.get(symbol), words].filter((w) => w !== undefined).join(" · "));
  return lines;
}

/** What the map marks: the picked ship (orange ring), the picked waypoint (white), a course's destination (blue). */
export interface CanvasMarks {
  ship: string | null;
  waypoint: string | null;
  destination: string | null;
}

/** What a click or a keypress on the map picked. */
export type CanvasPick = { kind: "waypoint"; symbol: string } | { kind: "ship"; symbol: string };

/**
 * The drawing of one system: sprites, orbit rings, ships and their transits, zoom, pan, and a ring on whatever
 * `marks` names. It holds no data and no selection: waypoints and this system's ships come as props, and a pick goes
 * out through `onPick` (`null` = a click on empty map; the click that ends a pan drag never reaches it). Without
 * `onPick` the map is read only: nothing is a button.
 *
 * - `kindOf`: a ship's kind of work, an opaque string (a `WorkKind` in the app). A place with more than three ships docked
 *   or in orbit shows its ships by kind: blocks with counts at any zoom, and near also rings of number chips (`arrangeShips`). Absent:
 *   every ship is one kind.
 * - `hiddenTypes`: waypoints of these types are not drawn, so they cannot be clicked or focused, and the orbit rings
 *   around them and their labels are gone. Ships stay.
 * - `onZoomOutPastFit`: opt-in. A zoom-out gesture at the fitted view calls it (the section goes up to the galaxy level);
 *   the Zoom out button then stays enabled at the fit. Absent: a zoom-out at the fit does nothing and the button is disabled.
 * - `bar`: nodes shown in a row under the map, after the zoom buttons. Without it the zoom buttons float over the map.
 * - `starType`: the system's type. A star stands at the game's (0, 0), under everything else; decoration only.
 * - `overlay`: nodes drawn over the map (the Overview map's Full map link, the System section's hint).
 * - `card`: a place's card, drawn as HTML next to the place it names (`card.symbol`), on the side with more room and clear of the place,
 *   following pan and zoom. The caller owns which card is open; the canvas keeps no selection and the card takes no pointer events,
 *   so it never moves the view and never hides a click from the map.
 *
 * A pick on the map never moves the view. A ship or waypoint newly named in `marks` that the map did not pick itself
 * (a panel row) is brought into view if it is off screen, with the least pan and `MAP_FIT_PADDING` to spare, zoom
 * unchanged; a ship is not followed after that. A course's destination and a marked ship's moves never pan.
 */
export function SystemCanvas({
  waypoints,
  ships,
  marks,
  onPick,
  kindOf,
  manual,
  construction,
  sellers,
  hiddenTypes,
  onZoomOutPastFit,
  bar,
  overlay,
  card,
  starType,
}: {
  waypoints: readonly Waypoint[];
  ships: readonly Ship[];
  marks: CanvasMarks;
  onPick?: (pick: CanvasPick | null) => void;
  kindOf?: (shipSymbol: string) => string;
  /** The words of each waypoint under construction (meta#521): a line under its label, so it shows at every zoom the label does. */
  construction?: ReadonlyMap<string, string>;
  /** The words of each market that sells the material picked on the Construction tab (meta#590): a ring and a line. */
  sellers?: ReadonlyMap<string, string> | undefined;
  /** Whether a ship is flown by hand: such a ship is never folded into a crowd, it is named in full at any zoom (`arrangeShips`). */
  manual?: (shipSymbol: string) => boolean;
  hiddenTypes?: ReadonlySet<string>;
  onZoomOutPastFit?: () => void;
  bar?: ReactNode;
  overlay?: ReactNode;
  card?: { symbol: string; children: ReactNode };
  /** The system's type, for the star at (0, 0); not read or unknown draws the neutral star. */
  starType?: string | null | undefined;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  // {id, x, y} in base coords — a 5x5 glyph can't state its own meaning.
  const [badgeTip, setBadgeTip] = useState<BadgeTip | null>(null);
  // The crowd whose list is open, by waypoint.
  const [openCrowd, setOpenCrowd] = useState<string | null>(null);

  const { ref: canvasRef, size } = useElementSize();
  const { width, height } = size;
  // The layout depends on the size alone, so the viewport can take its fit: a resize keeps the point at the centre.
  const layout = useMemo(
    () => buildSystemLayout(waypoints, { width, height, padding: MAP_FIT_PADDING }, { bodyRadius }),
    [waypoints, width, height],
  );
  const { view, isDragging, svgRef, zoomBy, reset, revealPoint, bind } = useMapViewport({
    width,
    height,
    fit: layout.fit,
    ...(onZoomOutPastFit && { onZoomOutPastFit }),
  });
  // What this map's own handlers just picked: that pick is on screen where it was clicked, so it is not revealed.
  const [mapPick, setMapPick] = useState<CanvasPick | null>(null);
  const [seenMarks, setSeenMarks] = useState(marks);

  const hasTransit = ships.some((s) => s.nav.status === "IN_TRANSIT");
  const now = useAnimationClock(hasTransit);
  const placedShips = useMemo(() => placeShips(ships, layout.index, now, { bodyRadius }), [ships, layout, now]);

  const pickedShip = ships.find((s) => s.symbol === marks.ship);
  // Its room over a ring (near) or under the body of a far crowd.
  const pickedHalfPx =
    pickedShip && (view.scale >= NEAR_SCALE ? CROWD_PICKED_PX : iconScreenSize(shipDrawing(pickedShip, true).hullPx, view.scale)) / 2;
  const { ships: arrangedShips, crowds } = useMemo(
    () =>
      arrangeShips(placedShips, layout.index, {
        scale: view.scale,
        bodyRadius,
        picked: marks.ship,
        ...(pickedHalfPx !== undefined && { pickedHalfPx }),
        ...(kindOf && { kindOf }),
        ...(manual && { manual }),
      }),
    [placedShips, layout, view.scale, marks.ship, pickedHalfPx, kindOf, manual],
  );

  // From the ship's placed position (arrangeShips leaves a ship under way where it is placed, so this is where its
  // sprite is drawn) to the destination's node: shorter as it flies.
  const transits = useMemo(
    () =>
      placedShips.flatMap(({ ship, pos }): Transit[] => {
        const flight = remainingFlight(ship, pos, layout.index);
        return flight ? [{ key: ship.symbol, ...flight }] : [];
      }),
    [placedShips, layout],
  );

  const isHidden = (type: string) => hiddenTypes?.has(type) ?? false;

  // A newly marked ship or waypoint that this map did not pick (a panel row) is brought into view, once, while
  // rendering. The memory of the map's own pick goes on every change of the marks, so it cannot swallow a later one.
  if (marks.ship !== seenMarks.ship || marks.waypoint !== seenMarks.waypoint || marks.destination !== seenMarks.destination) {
    setSeenMarks(marks);
    setMapPick(null);
    const fromMap = (kind: CanvasPick["kind"], symbol: string) => mapPick?.kind === kind && mapPick.symbol === symbol;
    if (marks.ship !== null && marks.ship !== seenMarks.ship && !fromMap("ship", marks.ship)) {
      const placed = arrangedShips.find((p) => p.ship.symbol === marks.ship);
      if (placed) revealPoint(placed.pos.x, placed.pos.y, MAP_FIT_PADDING);
    } else if (marks.waypoint !== null && marks.waypoint !== seenMarks.waypoint && !fromMap("waypoint", marks.waypoint)) {
      const node = layout.index.get(marks.waypoint);
      if (node && !isHidden(node.type)) revealPoint(node.x, node.y, MAP_FIT_PADDING);
    }
  }

  const shownNodes = useMemo(
    () => (hiddenTypes && hiddenTypes.size > 0 ? layout.nodes.filter((n) => !hiddenTypes.has(n.type)) : layout.nodes),
    [layout, hiddenTypes],
  );
  const shownRings = useMemo(
    () => (hiddenTypes && hiddenTypes.size > 0 ? layout.rings.filter((r) => !hiddenTypes.has(layout.index.get(r.symbol)?.type ?? "")) : layout.rings),
    [layout, hiddenTypes],
  );

  // Every chip touches its ship. A parked ship's place does not depend on the clock or the pointer, so chips do not
  // jump between frames.
  const labelled = shownNodes.filter(
    (n) => n.symbol === marks.destination || sellers?.has(n.symbol) === true || isLabelVisible(n, view.scale, { hovered: null, selected: marks.waypoint }),
  );
  const crowdBlocks = blockBoxes(crowds, view.scale);
  const chipPlaces = placeChips(arrangedShips, {
    scale: view.scale,
    picked: marks.ship,
    canvas: { left: -view.tx / view.scale, top: -view.ty / view.scale, right: (width - view.tx) / view.scale, bottom: (height - view.ty) / view.scale },
    words: labelBoxes(labelled, view.scale, sellers ? withSellers(construction, sellers) : construction),
    blocks: crowdBlocks,
    moving: new Set(ships.filter((s) => parkedWaypoint(s) === undefined).map((s) => s.symbol)),
  });

  // Only the symbols actually on screen get emitted into <defs>. Which sprites those are depends on *what* is on the
  // map, never on where it currently is, so this is keyed off `ships` rather than `placedShips`: keyed off the placed
  // ships it was recomputed (and the whole <defs> tree reconciled) on every animation frame of every transit.
  const mapIds = useMemo(() => mapSpriteIds(layout.nodes, ships), [layout, ships]);
  // The big views on screen, as one string: the list of ids stays the same from frame to frame.
  const bigIds = arrangedShips
    .filter((a) => drawsBig(a.compact, a.ship.symbol === marks.ship, view.scale))
    .map((a) => shipDrawing(a.ship, true).id)
    .join(" ");
  const starId = starSpriteId(starType);
  const spriteIds = useMemo(() => [starId, ...mapIds, ...(bigIds === "" ? [] : new Set(bigIds.split(" ")))], [starId, mapIds, bigIds]);

  // A drawn course: from where the ship is drawn to the destination's place in the layout (a moon's ends on its ring).
  const courseFrom = marks.ship === null ? undefined : arrangedShips.find((p) => p.ship.symbol === marks.ship)?.pos;
  const courseTo = marks.destination === null ? undefined : layout.index.get(marks.destination);
  const showCourse = courseFrom !== undefined && courseTo !== undefined && !isHidden(courseTo.type);

  // A crowd that is gone (its ships left) closes its list.
  const openList = crowds.find((c) => c.waypoint === openCrowd && c.blocks.length > 0);

  const closeCrowd = useCallback(() => { setOpenCrowd(null); }, []);

  const ready = waypoints.length > 0 && width > 0 && height > 0;
  // The card of a place in the layout (not a hidden type): beside it, clear of its drawn body.
  const cardNode = card === undefined ? undefined : layout.index.get(card.symbol);
  const cardAt =
    card === undefined || cardNode === undefined || isHidden(cardNode.type) || !ready
      ? undefined
      : cardAnchor(
          { x: cardNode.x * view.scale + view.tx, y: cardNode.y * view.scale + view.ty },
          { width, height },
          iconScreenSize(waypointBaseSize(cardNode.type), view.scale) / 2 + CARD_MARGIN_PX,
        );
  const destinationShown = courseTo !== undefined && !isHidden(courseTo.type) ? marks.destination : null;

  const zoom = {
    scale: view.scale,
    onZoomIn: () => { zoomBy(ZOOM_STEP); },
    onZoomOut: () => { zoomBy(1 / ZOOM_STEP); },
    onReset: reset,
    zoomOutAtFit: onZoomOutPastFit !== undefined,
  };

  const canvas = (
    <div className="lcars-system-map__canvas" ref={canvasRef}>
      {ready && (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          viewBox={`0 0 ${String(width)} ${String(height)}`}
          className={`lcars-system-map__svg${isDragging ? " is-dragging" : ""}`}
          tabIndex={0}
          onClick={() => { onPick?.(null); }}
          {...bind}
        >
          <SpriteDefs ids={spriteIds} />
          <g className="lcars-map__zoomed" transform={`translate(${String(view.tx)},${String(view.ty)}) scale(${String(view.scale)})`}>
            <OrbitRingLayer rings={shownRings} scale={view.scale} activeSymbol={activeRingSymbol(hovered, layout.index)} />
            {/* The game's (0, 0) through the places' own fit: compression keeps the origin, and a moon's ring moves no parent. */}
            <StarLayer at={project(layout.fit, 0, 0)} type={starType} scale={view.scale} />
            <TransitPathLayer transits={transits} scale={view.scale} />
            {showCourse && <CourseLayer from={courseFrom} to={courseTo} scale={view.scale} />}
            {/* Under the places and ships: a big ship's drawing is pressed where nothing else is. */}
            {onPick && (
              <ShipHulls
                ships={arrangedShips}
                scale={view.scale}
                selectedSymbol={marks.ship}
                onSelect={(symbol) => {
                  setMapPick({ kind: "ship", symbol });
                  onPick({ kind: "ship", symbol });
                }}
              />
            )}
            <WaypointLayer
              nodes={shownNodes}
              scale={view.scale}
              selectedSymbol={marks.waypoint}
              destinationSymbol={destinationShown}
              {...(construction && { marks: construction })}
              {...(onPick && {
                onSelect: (node) => {
                  setMapPick({ kind: "waypoint", symbol: node.symbol });
                  onPick({ kind: "waypoint", symbol: node.symbol });
                },
                onHover: setHovered,
                onBadgeHover: setBadgeTip,
              })}
            />
            <ShipLayer
              ships={arrangedShips}
              scale={view.scale}
              selectedSymbol={marks.ship}
              places={chipPlaces}
              {...(onPick && {
                onSelect: (symbol) => {
                  setMapPick({ kind: "ship", symbol });
                  onPick({ kind: "ship", symbol });
                },
                onBadgeHover: setBadgeTip,
              })}
            />
            {onPick && (
              <PlaceHits
                nodes={shownNodes}
                scale={view.scale}
                chips={arrangedShips.flatMap((a) => {
                  const at = chipPlaces.get(a.ship.symbol);
                  return at ? [chipBox(a, a.ship.symbol === marks.ship, view.scale, at)] : [];
                })}
                onSelect={(node) => {
                  setMapPick({ kind: "waypoint", symbol: node.symbol });
                  onPick({ kind: "waypoint", symbol: node.symbol });
                }}
                onHover={setHovered}
              />
            )}
            <CrowdLayer
              crowds={crowds}
              scale={view.scale}
              openWaypoint={openCrowd}
              {...(onPick && { onOpen: (waypoint: string) => { setOpenCrowd((open) => (open === waypoint ? null : waypoint)); } })}
            />
            <LabelLayer
              nodes={shownNodes}
              scale={view.scale}
              hovered={hovered}
              selectedWaypoint={marks.waypoint}
              destination={destinationShown}
              sellers={sellers}
              {...(construction && { marks: construction })}
            />
            {/* The chips again, over the words: no place's label may cover a ship's name. */}
            <ShipChips
              ships={raisedChips(arrangedShips, view.scale, marks.ship, chipPlaces, crowdBlocks)}
              scale={view.scale}
              selectedSymbol={marks.ship}
              places={chipPlaces}
            />
          </g>
        </svg>
      )}
      {/* Rendered as HTML over the canvas rather than inside the scaled <g>, so it needs no counter-scaling and can use
          the LCARS type styles. */}
      {badgeTip && BADGE_LABEL[badgeTip.id] && (
        <div
          className="lcars-map__tooltip"
          style={{
            left: `${String(badgeTip.x * view.scale + view.tx)}px`,
            top: `${String(badgeTip.y * view.scale + view.ty)}px`,
          }}
        >
          {BADGE_LABEL[badgeTip.id]}
        </div>
      )}
      {card !== undefined && cardAt !== undefined && (
        <div className={`lcars-map__card is-${cardAt.side}`} style={{ left: `${String(cardAt.left)}px`, top: `${String(cardAt.top)}px` }}>
          {card.children}
        </div>
      )}
      {openList && (
        <CrowdList
          crowd={openList}
          {...crowdListAnchor(openList, view, height)}
          onClose={closeCrowd}
        />
      )}
      {ready && !bar && (
        <MapControls {...zoom} />
      )}
      {overlay}
    </div>
  );

  if (!bar) return canvas;
  return (
    <div className="lcars-system-canvas">
      {canvas}
      <div className="lcars-system-canvas__bar">
        {ready && (
          <MapControls inline {...zoom} />
        )}
        {bar}
      </div>
    </div>
  );
}
