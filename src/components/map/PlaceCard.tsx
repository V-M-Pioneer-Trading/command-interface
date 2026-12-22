import { typeWords } from "../system/typeCopy";
import { placeTags, type PlaceWaypoint } from "./placeTags";

/**
 * What is at a place: symbol, type, distance, tags for what it has and lacks and one line of what we know, from the stored
 * waypoint row only. `distance` is whole units from the ship (null: not known; undefined: say none, a ship under way has no place to measure from), or `here`. It has no ship coupling, so
 * another screen can draw the same card.
 */
export function PlaceCard({ waypoint, distance, here = false }: { waypoint: PlaceWaypoint; distance: number | null | undefined; here?: boolean }) {
  const tags = placeTags(waypoint);
  const short = waypoint.symbol.split("-").at(-1) ?? waypoint.symbol;
  return (
    <div className="lcars-place-card" role="status" aria-label={`Place ${waypoint.symbol}`}>
      <p className="lcars-place-card__head">
        <strong>{short}</strong>
        <span>{typeWords(waypoint.type)}</span>
        {here ? <span>the ship is here</span> : distance !== undefined && <span>{distance === null ? "distance not known" : `${String(distance)} units`}</span>}
      </p>
      {(tags.has.length > 0 || tags.lacks.length > 0) && (
        <ul className="lcars-place-card__tags" aria-label="Tags">
          {tags.has.map((t) => <li key={t} className="lcars-place-card__tag">{t}</li>)}
          {tags.lacks.map((t) => <li key={t} className="lcars-place-card__tag is-lack">{t}</li>)}
        </ul>
      )}
      <p className="lcars-place-card__know">{tags.know}</p>
    </div>
  );
}
