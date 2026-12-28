import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { refreshIfTimedOut } from "../../api/client";
import { automationService, type Knob, type KnobClass } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_PLANNER_ADVISE, gateReason, useOperator } from "../../context/OperatorContext";
import { useKnobsQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { JoinedButtons, JoinedToggles } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { KnobCard } from "../knobs/KnobCard";
import { useKnobDrafts } from "../knobs/knobDraft";
import { catalogueKnobs, holdsAssumption, type KnobGroup } from "./knobCatalogue";
import "./KnobsTab.css";

const CLASS_KEYS: readonly KnobClass[] = ["policy", "alert", "model"];

/**
 * What the list shows and which knob the card holds. The pick is a knob name, stored as soon as a knob is shown, so a
 * poll that reorders or adds knobs cannot move the card; only a stored knob that is gone gives way to the first row.
 */
function useKnobView(knobs: readonly Knob[] | undefined) {
  const [cls, setCls] = useState<KnobClass>("policy");
  const [changedOn, setChangedOn] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const { sections, changed } = catalogueKnobs(knobs ?? []);
  const groups: KnobGroup[] = changedOn ? changed : (sections.find((s) => s.key === cls)?.groups ?? []);
  const knob = knobs?.find((k) => k.name === picked) ?? groups[0]?.knobs[0];
  if (knob && knob.name !== picked) setPicked(knob.name);

  return {
    sections,
    groups,
    knob,
    cls,
    changedOn,
    changedCount: changed.reduce((n, g) => n + g.knobs.length, 0),
    pick: setPicked,
    chooseClass: (next: KnobClass) => {
      setCls(next);
      setChangedOn(false);
      setPicked(sections.find((s) => s.key === next)?.groups[0]?.knobs[0]?.name ?? null);
    },
    toggleChanged: () => {
      // Back from "Changed", the class shown is the picked knob's, so its row is visible.
      if (changedOn && knob) setCls(knob.class);
      setChangedOn(!changedOn);
    },
  };
}

/** A knob's mark: an open draft wins over a value that is off its default. */
function Mark({ knob, open }: { knob: Knob; open: boolean }) {
  if (open) return <span className="lcars-autopilot-knobs__mark is-open">not saved</span>;
  if (knob.value !== knob.default) return <span className="lcars-autopilot-knobs__mark is-changed">changed</span>;
  return null;
}

/**
 * The Knobs tab: the three classes and the "Changed" filter over one list of knobs in groups, with the card of the
 * picked knob beside it. Values stay public to read; a write needs `planner:advise` and its controls render disabled
 * with the reason, never hidden. The drafts, the pick and the filter live here, above `QueryState`, so a failed read
 * loses none of them.
 */
export function KnobsTab() {
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const knobsQuery = useKnobsQuery();
  const operator = useOperator();
  const { getToken } = operator;
  const gate = gateReason(operator, SCOPE_PLANNER_ADVISE);
  const drafts = useKnobDrafts(knobsQuery.data);
  const view = useKnobView(knobsQuery.data);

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
    onSuccess: (saved) => {
      // Before the refetch answers: otherwise the card still says "not saved" and Save would send a second time.
      queryClient.setQueryData<Knob[]>(queryKeys.knobs(), (old) => old?.map((k) => (k.name === saved.name ? saved : k)));
      invalidateAfterSave();
    },
    onError: (err: Error) => {
      refreshIfTimedOut(err, invalidateAfterSave);
      pushAlert(err.message || "Failed to update knob");
    },
  });

  const row = (knob: Knob) => (
    <li key={knob.name}>
      <button
        type="button"
        className="lcars-autopilot-knobs__row"
        aria-pressed={knob.name === view.knob?.name}
        onClick={() => { view.pick(knob.name); }}
      >
        <span className="lcars-autopilot-knobs__what">{knob.description || knob.name}</span>
        {knob.description && <span className="lcars-autopilot-knobs__name">{knob.name}</span>}
        <span className="lcars-autopilot-knobs__end">
          <Mark knob={knob} open={drafts.isOpen(knob)} />
          <b className="lcars-autopilot-knobs__value">{knob.value}</b>
        </span>
      </button>
    </li>
  );

  const group = ({ key, title, knobs }: KnobGroup) => {
    const rows = <ul className="lcars-autopilot-knobs__rows">{knobs.map(row)}</ul>;
    if (title === null) return <div key={key}>{rows}</div>;
    return (
      <section key={key} role="group" aria-label={title} className="lcars-autopilot-knobs__group">
        <h3 className="lcars-autopilot-knobs__group-title">{title}</h3>
        {rows}
      </section>
    );
  };

  return (
    <QueryState query={knobsQuery} empty="Knob values are unavailable.">
      {(knobs) =>
        knobs.length === 0 ? (
          <p className="lcars-autopilot-section__note">No knobs</p>
        ) : (
          <div className="lcars-autopilot-knobs">
            <section className="lcars-autopilot-knobs__list" aria-label="Knob list">
              <Panel title="Knobs">
                <div className="lcars-autopilot-knobs__head">
                  <JoinedButtons
                    label="Knob class"
                    options={CLASS_KEYS}
                    value={view.changedOn ? undefined : view.cls}
                    onChange={view.chooseClass}
                    labelOf={(key) => {
                      const section = view.sections.find((s) => s.key === key);
                      return `${section?.title ?? key} ${String(section?.count ?? 0)}`;
                    }}
                  />
                  <JoinedToggles
                    label="Filter"
                    items={[{ key: "changed", label: `Changed · ${String(view.changedCount)}`, pressed: view.changedOn }]}
                    onToggle={view.toggleChanged}
                  />
                </div>
                <div className="lcars-autopilot-knobs__groups">
                  {view.groups.length === 0 ? (
                    <p className="lcars-autopilot-section__note">
                      {view.changedOn ? "Every knob is at its default" : "No knobs in this class"}
                    </p>
                  ) : (
                    view.groups.map(group)
                  )}
                </div>
              </Panel>
            </section>
            <div className="lcars-autopilot-knobs__side">
              {view.knob && (
                <KnobCard
                  key={view.knob.name}
                  knob={view.knob}
                  text={drafts.textOf(view.knob)}
                  open={drafts.isOpen(view.knob)}
                  assumption={holdsAssumption(view.knob.name)}
                  reason={gate}
                  saving={setMutation.isPending}
                  onText={(text) => { if (view.knob) drafts.setText(view.knob, text); }}
                  onSave={(name, value) => { setMutation.mutate({ name, value }); }}
                />
              )}
            </div>
          </div>
        )
      }
    </QueryState>
  );
}
