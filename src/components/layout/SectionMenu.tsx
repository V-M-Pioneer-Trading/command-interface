import { BUILT_SECTIONS, SECTIONS, navigate, type Section } from "../../routing/route";
import "./SectionMenu.css";

const NAMES: Record<Section, string> = {
  overview: "Overview",
  galaxy: "Galaxy",
  fleet: "Fleet",
  autopilot: "Autopilot",
  routes: "Routes",
  trading: "Trading",
  contracts: "Contracts",
};

/**
 * `runningContracts` is the number beside Contracts: drawn only above 0, so `null` (signed out, loading, a failed
 * read: an unknown) and 0 draw nothing. The button's name says it in words.
 */
export function SectionMenu({ current, runningContracts }: { current: Section | null; runningContracts?: number | null }) {
  return (
    <nav className="lcars-menu" aria-label="Sections">
      {SECTIONS.map((section, i) => {
        const built = BUILT_SECTIONS.includes(section);
        const count = section === "contracts" && runningContracts ? runningContracts : 0;
        return (
          <button
            key={section}
            type="button"
            className={`lcars-menu__block lcars-menu__block--${section}${section === current ? " lcars-menu__block--current" : ""}`}
            aria-current={section === current ? "page" : undefined}
            aria-label={count > 0 ? `${NAMES[section]}, ${String(count)} running` : undefined}
            disabled={!built}
            title={built ? undefined : `${NAMES[section]} is not built yet`}
            onClick={() => { navigate(section); }}
          >
            <span className="lcars-menu__number" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
            <span className="lcars-menu__name">
              {NAMES[section]}
              {count > 0 && <span className="lcars-menu__count">{count}</span>}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
