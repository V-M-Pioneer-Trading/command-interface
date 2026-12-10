import { useMutation } from "@tanstack/react-query";
import { automationService } from "../../api/automationService";
import {
  NO_ADVISE_SCOPE_REASON,
  SCOPE_PLANNER_ADVISE,
  SIGNED_OUT_ADVISE_REASON,
  useOperator,
} from "../../context/OperatorContext";
import { useAlerts } from "../../context/AlertContext";
import { AUTOPILOT_TABS, navigateAutopilot, type AutopilotTab } from "../../routing/route";
import { JoinedButtons } from "../common/JoinedButtons";
import { PillButton } from "../common/PillButton";
import { KnobsTab } from "./KnobsTab";
import { LogTab } from "./LogTab";
import { ModelTab } from "./ModelTab";
import { StatusTab } from "./StatusTab";
import "./AutopilotSection.css";

const REQUESTED_SHOWN_MS = 5_000;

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

  const replanReason = canAdvise ? undefined : isSignedIn ? NO_ADVISE_SCOPE_REASON : SIGNED_OUT_ADVISE_REASON;

  return (
    <div className="lcars-autopilot-section">
      <div className="lcars-autopilot-section__strip">
        <h2 className="lcars-autopilot-section__title">Autopilot</h2>
        <JoinedButtons
          label="Autopilot tab"
          options={AUTOPILOT_TABS}
          value={tab}
          labelOf={(t) => TAB_LABEL[t]}
          onChange={navigateAutopilot}
        />
        <div className="lcars-autopilot-section__replan">
          {replan.isSuccess && replan.data !== null && (
            <span role="status" className="lcars-autopilot-section__requested">Replan requested</span>
          )}
          <PillButton
            accent="tan"
            disabled={!canAdvise || replan.isPending}
            title={replanReason ?? (replan.isPending ? "Asking for a replan…" : undefined)}
            onClick={() => {
              // "Replan requested" is only news for a moment: the server replans after its debounce, long before the
              // operator would still care that they asked.
              replan.mutate(undefined, { onSuccess: () => { window.setTimeout(replan.reset, REQUESTED_SHOWN_MS); } });
            }}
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
