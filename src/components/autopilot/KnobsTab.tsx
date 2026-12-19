import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { WriteTimeoutError } from "../../api/client";
import { automationService, type Knob, type KnobClass } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_PLANNER_ADVISE, gateReason, useOperator } from "../../context/OperatorContext";
import { useKnobsQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import type { Accent } from "../common/accent";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { KnobRow } from "../knobs/KnobRow";
import { catalogueKnobs, type KnobGroup } from "./knobCatalogue";
import "./KnobsTab.css";

/** Brackets are orange, tan, peach, lavender and blue only; red and the other states are not for classes. */
const CLASS_ACCENT: Record<KnobClass, Accent> = { policy: "orange", alert: "tan", model: "blue" };

interface Editing {
  busy: boolean;
  reason: string | undefined;
  onSave: (name: string, value: number) => void;
}

function Group({ group, editing }: { group: KnobGroup; editing: Editing }) {
  const list = (
    <ul className={`lcars-autopilot-knobs__list${group.sideBySide ? " lcars-autopilot-knobs__list--side-by-side" : ""}`}>
      {group.knobs.map((knob) => (
        <KnobRow key={knob.name} knob={knob} busy={editing.busy} reason={editing.reason} onSave={editing.onSave} />
      ))}
    </ul>
  );
  if (group.title === null) return list;
  return (
    <section role="group" aria-label={group.title} className="lcars-autopilot-knobs__group">
      <h3 className="lcars-autopilot-knobs__group-title">
        {group.title}
        {group.blurb && <span className="lcars-autopilot-knobs__group-blurb">{group.blurb}</span>}
      </h3>
      {list}
    </section>
  );
}

function KnobsBody({ knobs, editing, gate }: { knobs: readonly Knob[]; editing: Editing; gate: string | undefined }) {
  // All three classes stay mounted and the inactive ones are `hidden`: a switch must not unmount a KnobRow, or an
  // unsaved draft in it would be lost (the old panel showed all three at once and never lost one).
  const [active, setActive] = useState<KnobClass>("policy");
  const { sections, changed } = catalogueKnobs(knobs);

  return (
    <div className="lcars-autopilot-knobs">
      <div role="group" aria-label="Knob class" className="lcars-autopilot-knobs__switch">
        {sections.map((section) => (
          <button
            key={section.key}
            type="button"
            aria-pressed={section.key === active}
            className={`lcars-autopilot-knobs__class lcars-autopilot-knobs__class--${section.key}`}
            onClick={() => { setActive(section.key); }}
          >
            <span className="lcars-autopilot-knobs__class-head">
              <span className="lcars-autopilot-knobs__class-name">{section.title}</span>
              <span className="lcars-autopilot-knobs__class-count">{section.count}</span>
            </span>
            <span className="lcars-autopilot-knobs__class-text">{section.text}</span>
          </button>
        ))}
      </div>

      <div className="lcars-autopilot-knobs__main">
        {gate && <p className="lcars-autopilot-knobs__gated">{gate}</p>}
        {sections.map((section) => (
          <div key={section.key} hidden={section.key !== active} className="lcars-autopilot-knobs__class-view">
            <Panel title={section.title} accent={CLASS_ACCENT[section.key]}>
              {section.groups.length === 0 ? (
                <p className="lcars-autopilot-section__note">No knobs in this class</p>
              ) : (
                section.groups.map((group) => <Group key={group.key} group={group} editing={editing} />)
              )}
            </Panel>
          </div>
        ))}
      </div>

      <aside className="lcars-autopilot-knobs__changed" aria-label="Knobs not at their default">
        <div className="lcars-autopilot-section__bar lcars-autopilot-section__bar--yellow">
          <span>Not at default</span>
          <span>{changed.length}</span>
        </div>
        {changed.length === 0 ? (
          <p className="lcars-autopilot-section__note">Every knob is at its default</p>
        ) : (
          <ul className="lcars-autopilot-knobs__changed-list">
            {changed.map(({ knob, classTitle }) => (
              <li key={knob.name} className="lcars-autopilot-section__card lcars-autopilot-section__card--yellow lcars-autopilot-knobs__changed-row">
                <span className="lcars-autopilot-knobs__changed-name">{knob.name}</span>
                <span className="lcars-autopilot-knobs__changed-value">{knob.value}</span>
                <span className="lcars-autopilot-knobs__changed-meta">default {knob.default} · {classTitle}</span>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}

/**
 * The Knobs tab: the three classes as a left switch, the knobs of the chosen class in groups, the knobs not at their
 * default on the right. Editing, validation and gating are the old Knobs panel's: values stay public to read, a write
 * needs `planner:advise` and its controls render disabled with the reason, never hidden.
 */
export function KnobsTab() {
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const knobsQuery = useKnobsQuery();
  const operator = useOperator();
  const { getToken } = operator;
  const gate = gateReason(operator, SCOPE_PLANNER_ADVISE);

  const invalidateAfterSave = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.knobs() });
    // A successful edit is logged as a knob_changed event server-side: refresh the Log tab's read. A model prior
    // edit also changes what the planner believes, so the Model tab's read is refreshed too.
    void queryClient.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.plannerModel() });
  };

  const setMutation = useMutation({
    mutationFn: async ({ name, value }: { name: string; value: number }) =>
      automationService.setKnob(name, value, await getToken()),
    onSuccess: invalidateAfterSave,
    onError: (err: Error) => {
      // A timed-out save may have landed: re-read what a save moves, no success path.
      if (err instanceof WriteTimeoutError) invalidateAfterSave();
      pushAlert(err.message || "Failed to update knob");
    },
  });

  const editing: Editing = {
    busy: setMutation.isPending || gate !== undefined,
    reason: gate,
    onSave: (name, value) => { setMutation.mutate({ name, value }); },
  };

  return (
    <QueryState query={knobsQuery} empty="Knob values are unavailable.">
      {(knobs) =>
        knobs.length === 0 ? (
          <p className="lcars-autopilot-section__note">No knobs</p>
        ) : (
          <KnobsBody knobs={knobs} editing={editing} gate={gate} />
        )
      }
    </QueryState>
  );
}
