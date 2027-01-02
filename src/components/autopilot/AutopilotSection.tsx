import { useMutation } from "@tanstack/react-query";
import { automationService } from "../../api/automationService";
import { SCOPE_PLANNER_ADVISE, gateReason, useOperator } from "../../context/OperatorContext";
import { useAlerts } from "../../context/AlertContext";
import { AUTOPILOT_TABS, navigateRoute, type AutopilotTab } from "../../routing/route";
import { JoinedButtons } from "../common/JoinedButtons";
import { PillButton } from "../common/PillButton";
import { KnobsTab } from "./KnobsTab";
import { LogTab } from "./LogTab";
import { RoutinesTab } from "./RoutinesTab";
import { StatusTab } from "./StatusTab";
import "./AutopilotSection.css";

/** The time a replan was asked for, so the line says when it was news and does not pose as a status. */
const requestedAt = (submittedAt: number) =>
  new Date(submittedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const TAB_LABEL: Record<AutopilotTab, string> = { status: "Status", knobs: "Knobs", log: "Log", routines: "Routines" };

/**
 * `#/autopilot/<tab>`: the autopilot's problems and plan, knobs, log and routines, one tab at a time. The tab is the hash;
 * `modelAsked` is `#/autopilot/model`, the Knobs tab on its Model class.
 */
export function AutopilotSection({ tab, modelAsked = false, routine }: { tab: AutopilotTab; modelAsked?: boolean; routine?: string | undefined }) {
  const { pushAlert } = useAlerts();
  const operator = useOperator();
  const { getToken } = operator;
  const replanReason = gateReason(operator, SCOPE_PLANNER_ADVISE);

  // The server only sets a flag; the replan itself runs after `replan.debounceSeconds`. So nothing is invalidated: the
  // polls pick up what it changes. `null` = the route 404'd (no fleet scheduler on this deployment).
  const replan = useMutation({
    mutationFn: async () => automationService.replan(await getToken()),
    onSuccess: (answer) => {
      if (answer === null) pushAlert("Replan needs the fleet scheduler; this deployment has none.");
    },
    onError: (err: Error) => { pushAlert(err.message || "Replan failed"); },
  });


  return (
    <div className="lcars-autopilot-section">
      <div className="lcars-autopilot-section__strip">
        <h2 className="lcars-autopilot-section__title">Autopilot</h2>
        <JoinedButtons
          label="Autopilot tab"
          options={AUTOPILOT_TABS}
          value={tab}
          labelOf={(t) => TAB_LABEL[t]}
          onChange={(next) => { navigateRoute({ kind: "autopilot", tab: next }); }}
        />
        <div className="lcars-autopilot-section__replan">
          {replan.isSuccess && replan.data !== null && (
            <span role="status" className="lcars-autopilot-section__requested">
              Replan requested at {requestedAt(replan.submittedAt)}
            </span>
          )}
          <PillButton
            accent="tan"
            disabled={replanReason !== undefined || replan.isPending}
            title={replanReason ?? (replan.isPending ? "Asking for a replan…" : undefined)}
            onClick={() => { replan.mutate(); }}
          >
            Replan now
          </PillButton>
        </div>
      </div>
      {tab === "status" && <StatusTab />}
      {tab === "knobs" && <KnobsTab modelAsked={modelAsked} />}
      {tab === "log" && <LogTab />}
      {tab === "routines" && <RoutinesTab key={routine ?? ""} named={routine} />}
    </div>
  );
}
