import { ROUTES_HREF, sectionHref } from "../../routing/route";
import { JoinedButtons } from "../common/JoinedButtons";

const VIEWS = ["ships", "routes"] as const;

/** The Ships | Routes switch in Fleet's strip. Each view has its own hash, so a change is a history entry. */
export function FleetViews({ current }: { current: (typeof VIEWS)[number] }) {
  return (
    <div className="lcars-fleet__views">
      <JoinedButtons
        label="View"
        options={VIEWS}
        value={current}
        labelOf={(view) => (view === "ships" ? "Ships" : "Routes")}
        onChange={(view) => { window.location.hash = view === "ships" ? sectionHref("fleet") : ROUTES_HREF; }}
      />
    </div>
  );
}
