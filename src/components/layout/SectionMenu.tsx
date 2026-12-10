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

export function SectionMenu({ current }: { current: Section | null }) {
  return (
    <nav className="lcars-menu" aria-label="Sections">
      {SECTIONS.map((section, i) => {
        const built = BUILT_SECTIONS.includes(section);
        return (
          <button
            key={section}
            type="button"
            className={`lcars-menu__block lcars-menu__block--${section}${section === current ? " lcars-menu__block--current" : ""}`}
            aria-current={section === current ? "page" : undefined}
            disabled={!built}
            title={built ? undefined : `${NAMES[section]} is not built yet`}
            onClick={() => { navigate(section); }}
          >
            <span className="lcars-menu__number" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
            <span>{NAMES[section]}</span>
          </button>
        );
      })}
    </nav>
  );
}
