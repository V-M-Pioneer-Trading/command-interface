import { useCountdown } from "../../../hooks/useCountdown";
import { Panel } from "../../common/Panel";
import { PillButton } from "../../common/PillButton";
import { RefineBar } from "../../shipDetail/RefineBar";
import { SurveyList } from "../../shipDetail/SurveyList";
import { HAND_COOLING_REASON, handDrawn, handReason } from "../handActions";
import { NegotiateButton } from "../NegotiateButton";
import { ShipControls } from "../ShipControls";
import type { ShipFacts } from "./facts";
import type { ToolProps, ToolRow } from "./types";

const NEITHER = "Under way: needs a scanner or a refinery";

/**
 * Work row. Dim only when no control of the tool can act in the ship's state (product ruling, meta#396): under way
 * that is a ship with neither a scanner nor a refinery (Refine has no nav gate); docked or in orbit something always acts (Chart, Negotiate).
 */
// eslint-disable-next-line react-refresh/only-export-components -- the tool seam: a tool's pure `row` sits beside its `Middle`, and only dev hot reload cares
export function row({ ship }: ShipFacts): ToolRow {
  const status = ship.nav.status;
  if (status === "IN_TRANSIT") {
    // Said from what the ship has: a scanner scans, a refinery refines (Refine has no state gate), extracting needs orbit.
    const scans = handDrawn("scanShips", ship);
    const refines = handDrawn("refine", ship);
    if (!scans && !refines) return { subtitle: NEITHER, dim: NEITHER };
    const works = scans && refines ? "scans and refining work" : scans ? "scans work" : "refining works";
    return { subtitle: `Under way: ${works}, extracting needs orbit` };
  }
  return { subtitle: status === "IN_ORBIT" ? "In orbit: survey, extract, scan" : "Docked: survey and extract need orbit" };
}

/** Today's extract and survey controls, the hand controls (Siphon, scans, Chart), Refine and Negotiate, until the Work part lands. */
export function Middle({ facts, actions }: ToolProps) {
  const { ship, here } = facts;
  const { act, blocked, surveys } = actions;
  const cooling = useCountdown(ship.cooldown.expiration) > 0;
  const off = blocked !== null;
  const coolingReason = cooling ? HAND_COOLING_REASON : undefined;
  return (
    <Panel title="Work" accent="orange" className="lcars-ship__bay">
      {ship.nav.status === "IN_ORBIT" && (
        <>
          <div className="lcars-ship__actions">
            <span className="lcars-ship__label">In orbit</span>
            <PillButton accent="tan" disabled={off || cooling} title={blocked ?? coolingReason} onClick={() => { act({ kind: "survey" }); }}>
              Survey
            </PillButton>
            <PillButton accent="violet" disabled={off || cooling} title={blocked ?? coolingReason} onClick={() => { act({ kind: "extract" }); }}>
              Extract
            </PillButton>
          </div>
          <SurveyList
            surveys={surveys}
            disabled={off || cooling}
            reason={blocked ?? coolingReason}
            onExtract={(survey) => { act({ kind: "extractWithSurvey", survey }); }}
          />
        </>
      )}
      <ShipControls ship={ship} actions={actions} here={here} group="work" />
      {handDrawn("refine", ship) && (
        <RefineBar
          reason={handReason("refine", { blocked, ship, cooling, here })}
          onRefine={(produce) => { act({ kind: "refine", produce }); }}
        />
      )}
      <div className="lcars-ship__actions">
        <NegotiateButton ship={ship} actions={actions} />
      </div>
    </Panel>
  );
}
