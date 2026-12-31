import type { ConstructionMaterial } from "../../api/automationService";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import type { ConstructionView } from "../../hooks/useConstructionProject";
import { useNow } from "../../hooks/useNow";
import { useSetConstructionShips } from "../../hooks/useSetConstructionShips";
import { tradingHref } from "../../routing/route";
import { readAge } from "../../utils/construction";
import { NOT_ANSWERED, NOT_READ, broughtWords, progressWords, stateWords, toFinish } from "../../utils/constructionProject";
import { formatNumber } from "../../utils/formatNumber";
import { shortSymbol } from "../../utils/spaceTraders";
import { GoodName } from "../common/GoodName";
import { JoinedButtons } from "../common/JoinedButtons";
import { PillButton } from "../common/PillButton";
import { MadeFrom } from "../supply/MadeFrom";
import { typeWords } from "../system/typeCopy";
import "./ConstructionTab.css";

const COUNTS = ["0", "1", "2", "3", "5"] as const;

/** What the number does today: storing it assigns no ship, so no sentence may say that ships work. */
function countWords(ships: number | null, readAt: string | null, place: string, now: number): string {
  if (ships === null) return "How many ships are set is not known.";
  if (ships === 0) return "0 is off: the autopilot brings nothing. You can still supply by hand: buy in Cargo, fly there, Supply.";
  const read =
    readAt === null
      ? `The site is not read yet; read it in ${place}'s place panel.`
      : `The site was ${readAge(readAt, now).replace("Read", "read")}; read it again in ${place}'s place panel.`;
  return `Set to ${String(ships)}. No ship works on a site by itself yet: the autopilot assigns none. ${read} Supply by hand: buy in Cargo, fly there, Supply.`;
}

/**
 * The Construction tab (meta#590): what is built, how many ships are set on it, each material with its state, the least
 * the rest costs and what was brought. Everything is the one project read; picking a material reads only what it is
 * made from. Reading the site again is the place panel's button: the tab only leads there.
 */
export function ConstructionTab({
  systemSymbol: system,
  view,
  material,
  onMaterial,
  onPickWaypoint,
}: {
  systemSymbol: string;
  view: ConstructionView;
  material: string | null;
  onMaterial: (tradeSymbol: string) => void;
  onPickWaypoint: (symbol: string) => void;
}) {
  const operator = useOperator();
  const now = useNow();
  const set = useSetConstructionShips(system);
  const { project, materials, ships } = view;
  const { readAt } = project;
  const reason = gateReason(operator, SCOPE_FLEET_CONTROL) ?? (ships === null ? NOT_ANSWERED : undefined);
  const place = shortSymbol(project.waypoint, system);
  const open = (
    <PillButton accent="blue" onClick={() => { onPickWaypoint(project.waypoint); }}>
      {`Open ${place} to read ${readAt === null ? "the site" : "it again"} ›`}
    </PillButton>
  );

  return (
    <section aria-label="Construction project" className="lcars-construction-tab">
      <p className="lcars-construction-tab__head">
        <span className="lcars-construction-tab__title">{`${typeWords(project.type)} · ${place}`}</span>
        <b className="lcars-construction-tab__percent">{progressWords(readAt, materials)}</b>
      </p>
      {project.type === "JUMP_GATE" && (
        <p className="lcars-construction-tab__text">
          When it is built, ships leave this system by jump. Until then only a ship with a warp drive gets out.
        </p>
      )}

      <div className="lcars-construction-tab__ships">
        <div className="lcars-construction-tab__count">
          <span>Ships that work on it</span>
          <JoinedButtons
            label="Ships that work on it"
            options={COUNTS}
            value={ships === null ? undefined : (String(ships) as (typeof COUNTS)[number])}
            disabled={reason !== undefined || set.running}
            title={reason}
            onChange={(n) => { set.press(Number(n)); }}
          />
        </div>
        <p className="lcars-construction-tab__note">{countWords(ships, readAt, place, now)}</p>
        {set.unanswered && !set.running && view.stale && (
          <p className="lcars-query-state lcars-query-state--error" role="status">
            Sent, but not read back yet: the number shown is from before the press.
          </p>
        )}
        {set.error !== null && (
          <p className="lcars-query-state lcars-query-state--error" role="alert">
            The number was not confirmed: {set.error}
          </p>
        )}
      </div>

      {materials === null ? (
        <p className="lcars-query-state lcars-query-state--error">{NOT_ANSWERED}</p>
      ) : readAt === null ? (
        <>
          <p className="lcars-system__line">{NOT_READ}</p>
          {open}
        </>
      ) : (
        <>
          <h3 className="lcars-system__sub">What it still needs · click one to see its sellers on the map</h3>
          <ul className="lcars-system__rows">
            {materials.map((m) => (
              <Material key={m.tradeSymbol} m={m} system={system} now={now} picked={material === m.tradeSymbol} onPick={onMaterial} />
            ))}
          </ul>
          <ToFinish project={project} />
          <h3 className="lcars-system__sub">Brought</h3>
          <ul className="lcars-system__plain">
            {materials.map((m) => (
              <li key={m.tradeSymbol} className="lcars-construction-tab__text">
                {broughtWords(m, readAt, now)}
              </li>
            ))}
          </ul>
          <p className="lcars-construction__read">
            <span className="lcars-system__line">{`Site ${readAge(readAt, now).replace("Read", "read")}`}</span>
            {open}
          </p>
        </>
      )}
    </section>
  );
}

function ToFinish({ project }: { project: ConstructionView["project"] }) {
  const { cost, sentence } = toFinish(project);
  return (
    <div className="lcars-construction-tab__finish">
      <p className="lcars-construction-tab__count">
        <span>To finish</span>
        <b>{cost}</b>
      </p>
      {sentence !== null && <p className="lcars-construction-tab__text">{sentence}</p>}
    </div>
  );
}

function Material({
  m,
  system,
  now,
  picked,
  onPick,
}: {
  m: ConstructionMaterial;
  system: string;
  now: number;
  picked: boolean;
  onPick: (tradeSymbol: string) => void;
}) {
  return (
    <li>
      <button type="button" className="lcars-construction__material" aria-pressed={picked} onClick={() => { onPick(m.tradeSymbol); }}>
        <span>
          <GoodName symbol={m.tradeSymbol} size={24} />
        </span>
        <span>
          {formatNumber(m.fulfilled)} of {formatNumber(m.required)}
        </span>
        <span className="lcars-system__gauge-track" aria-hidden="true">
          <span className="lcars-system__gauge-fill" style={{ width: `${String(m.required > 0 ? Math.min(100, (m.fulfilled / m.required) * 100) : 0)}%` }} />
        </span>
        <span className="lcars-construction-tab__state">{stateWords(m, system, now)}</span>
      </button>
      {picked && (
        <>
          <span className="lcars-supply__label">Made from</span>
          <MadeFrom
            system={system}
            good={m.tradeSymbol}
            pick={(good) => (
              <a className="lcars-supply__good" href={tradingHref(system, good)}>
                <GoodName symbol={good} size={24} />
              </a>
            )}
          />
        </>
      )}
    </li>
  );
}
