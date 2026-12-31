import type { ConstructionView } from "../../hooks/useConstructionProject";
import { percentOf } from "../../utils/construction";
import { progressWords, shipsWord } from "../../utils/constructionProject";
import { typeWords } from "../system/typeCopy";
import "./ConstructionTab.css";

/** "Construction · Jump gate · 41 % · 2 ships" on the strip (meta#590): a button that opens the tab. */
export function ConstructionStrip({ view, onOpen }: { view: ConstructionView; onOpen: (() => void) | undefined }) {
  const { project, materials, ships } = view;
  const percent = materials === null || project.readAt === null ? null : percentOf(materials);
  return (
    <button
      type="button"
      className="lcars-construction-strip"
      disabled={onOpen === undefined}
      title={onOpen === undefined ? "The tab needs the system's map, which is not shown" : undefined}
      onClick={onOpen}
    >
      <span className="lcars-construction-strip__label">Construction</span>
      {" · "}
      <b>{typeWords(project.type)}</b>
      {" · "}
      <b>{progressWords(project.readAt, materials)}</b>
      {percent !== null && (
        <span className="lcars-construction-strip__bar" aria-hidden="true">
          <span style={{ width: `${String(percent)}%` }} />
        </span>
      )}
      {" · "}
      <span className="lcars-construction-strip__ships">{ships === null ? "—" : shipsWord(ships)}</span>
    </button>
  );
}
