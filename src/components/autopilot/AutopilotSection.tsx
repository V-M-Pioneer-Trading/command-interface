import { useMutation } from "@tanstack/react-query";
import { automationService } from "../../api/automationService";
import { SCOPE_PLANNER_ADVISE, useOperator } from "../../context/OperatorContext";
import { useAlerts } from "../../context/AlertContext";
import { AUTOPILOT_TABS, autopilotHref, type AutopilotTab } from "../../routing/route";
import { JoinedButtons } from "../common/JoinedButtons";
import { PillButton } from "../common/PillButton";
import { KnobsTab } from "./KnobsTab";
import { LogTab } from "./LogTab";
import { ModelTab } from "./ModelTab";
import { StatusTab } from "./StatusTab";
import "./AutopilotSection.css";

const TAB_LABEL: Record<AutopilotTab, string> = { status: "Status", knobs: "Knobs", model: "Model", log: "Log" };

/** `#/autopilot/<tab>`: the autopilot's problems and plan, knobs, model and log, one tab at a time. The tab is the hash. */
export function AutopilotSection({ tab }: { tab: AutopilotTab }) {
  const { pushAlert } = useAlerts();
  const { isSignedIn, can, getToken } = useOperator();
  const canAdvise = can(SCOPE_PLANNER_ADVISE);

  // The server only sets a flag; the replan itself runs after `replan.debounceSeconds`. So nothing is invalidated: the
  // polls pick up what it changes. `null` = the route 404'd (no fleet scheduler on this deployment).
  const replan = useMutation({
    mutationFn: async () => automationService.replan(await getToken()),
    onSuccess: (answer) => {
      if (answer === null) pushAlert("Replan needs the fleet scheduler; this deployment has none.");
    },
    onError: (err: Error) => { pushAlert(err.message || "Replan failed"); },
  });

  const replanReason = canAdvise
    ? undefined
    : isSignedIn
      ? "This account has no planner:advise scope, so it cannot ask for a replan."
      : "Sign in as an operator to ask for a replan.";

  return (
    <div className="lcars-autopilot-section">
      <div className="lcars-autopilot-section__strip">
        <h2 className="lcars-autopilot-section__title">Autopilot</h2>
        <JoinedButtons
          label="Autopilot tab"
          options={AUTOPILOT_TABS}
          value={tab}
          labelOf={(t) => TAB_LABEL[t]}
          onChange={(next) => { window.location.hash = autopilotHref(next); }}
        />
        <div className="lcars-autopilot-section__replan">
          {replan.isSuccess && replan.data !== null && (
            <span role="status" className="lcars-autopilot-section__requested">Replan requested</span>
          )}
          <PillButton
            accent="tan"
            disabled={!canAdvise || replan.isPending}
            title={replanReason ?? (replan.isPending ? "Asking for a replan…" : undefined)}
            onClick={() => { replan.mutate(); }}
          >
            Replan now
          </PillButton>
        </div>
      </div>
      {tab === "status" && <StatusTab />}
      {tab === "knobs" && <KnobsTab />}
      {tab === "model" && <ModelTab />}
      {tab === "log" && <LogTab />}
    </div>
  );
}
