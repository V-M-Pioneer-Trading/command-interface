import { useState } from "react";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { refreshIfTimedOut } from "../../api/client";
import { automationService, type Knob, type KnobClass } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_PLANNER_ADVISE, gateReason, useOperator } from "../../context/OperatorContext";
import { useAutopilotEventsQuery, useKnobsQuery, usePlannerModelQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { JoinedButtons, JoinedToggles } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { KnobCard } from "../knobs/KnobCard";
import { useKnobDrafts } from "../knobs/knobDraft";
import { BeliefLines, BeliefNote, FieldTable } from "./BeliefParts";
import { beliefNow, modelRead, withUnit, type ModelRead } from "./beliefs";
import { KnobHistory } from "./KnobHistory";
import { beliefOfKnob, catalogueKnobs, isChanged, modelBeliefs, type KnobGroup } from "./knobCatalogue";
import "./KnobsTab.css";

const CLASS_KEYS: readonly KnobClass[] = ["policy", "alert", "model"];

/**
 * What the list shows and which knob the card holds. The pick is a knob name, stored as soon as a knob is shown, so a
 * poll that reorders or adds knobs cannot move the card; only a stored knob that is gone gives way to the first row.
 */
function useKnobView(knobs: readonly Knob[] | undefined, modelAsked: boolean) {
  const [cls, setCls] = useState<KnobClass>(modelAsked ? "model" : "policy");
  const [changedOn, setChangedOn] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const { sections, changed } = catalogueKnobs(knobs ?? []);
  const groups: KnobGroup[] = changedOn ? changed : (sections.find((s) => s.key === cls)?.groups ?? []);
  const knob = knobs?.find((k) => k.name === picked) ?? groups[0]?.knobs[0];
  if (knob && knob.name !== picked) setPicked(knob.name);

  const chooseClass = (next: KnobClass) => {
    setCls(next);
    setChangedOn(false);
    setPicked(sections.find((s) => s.key === next)?.groups[0]?.knobs[0]?.name ?? null);
  };
  // The route turning to the model hash while mounted is a click on the Model class.
  const [asked, setAsked] = useState(modelAsked);
  if (asked !== modelAsked) {
    setAsked(modelAsked);
    if (modelAsked) chooseClass("model");
  }

  return {
    sections,
    groups,
    knob,
    cls,
    changedOn,
    changedCount: changed.reduce((n, g) => n + g.knobs.length, 0),
    pick: setPicked,
    chooseClass,
    toggleChanged: () => {
      // Back from "Changed", the class shown is the picked knob's, so its row is visible.
      if (changedOn && knob) setCls(knob.class);
      setChangedOn(!changedOn);
    },
  };
}

const UNANSWERED_MARK = { pending: "loading…", failed: "read failed", unavailable: "unavailable" } as const;

/**
 * A knob's mark: an open draft wins. A belief's knob then says whether the planner's value is measured or assumed, or
 * why that is not known; any other knob whether it is off its default.
 */
function Mark({ knob, open, read }: { knob: Knob; open: boolean; read: ModelRead }) {
  if (open) return <span className="lcars-autopilot-knobs__mark is-open">not saved</span>;
  if (beliefOfKnob(knob.name)) {
    const belief = beliefNow(read, knob);
    const source = belief && (belief.provenance === "measured" ? "measured" : "assumed");
    const state = source ?? (read.state === "answered" ? "unavailable" : UNANSWERED_MARK[read.state]);
    return <span className={`lcars-autopilot-knobs__mark is-${source ?? (read.state === "failed" ? "failed" : "unanswered")}`}>{state}</span>;
  }
  if (isChanged(knob)) return <span className="lcars-autopilot-knobs__mark is-changed">changed</span>;
  return null;
}

/**
 * The Knobs tab: the three classes and the "Changed" filter over one list of knobs in groups, with the card of the
 * picked knob beside it. Values stay public to read; a write needs `planner:advise` and its controls render disabled
 * with the reason, never hidden. The drafts, the pick and the filter live here, above `QueryState`, so a failed read
 * loses none of them. The Model class is what the planner believes: a belief is the row of the knob that holds its
 * assumption. The model and event reads are made here, so only while this tab shows.
 */
export function KnobsTab({ modelAsked }: { modelAsked: boolean }) {
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const knobsQuery = useKnobsQuery();
  const operator = useOperator();
  const { getToken } = operator;
  const gate = gateReason(operator, SCOPE_PLANNER_ADVISE);
  const drafts = useKnobDrafts(knobsQuery.data);
  const view = useKnobView(knobsQuery.data, modelAsked);
  const read = modelRead(usePlannerModelQuery());
  const events = useAutopilotEventsQuery();
  const measured = read.state === "answered" ? modelBeliefs(read.model, knobsQuery.data).measured : null;

  const invalidateAfterSave = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.knobs() });
    // A successful edit is logged as a knob_changed event server-side: refresh the event read (the changes, the Log). A
    // model prior edit also changes what the planner believes, so the model read is refreshed too.
    void queryClient.invalidateQueries({ queryKey: queryKeys.autopilotEvents() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.plannerModel() });
  };

  const setMutation = useMutation({
    mutationKey: queryKeys.knobSave(),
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

  // From the mutation cache, not this instance's `isPending`: a save outlives a visit to another tab.
  const saving = useIsMutating({ mutationKey: queryKeys.knobSave() }) > 0;
  // A button shuts only once the pending state renders; the cache knows at once, so two clicks in the same instant send
  // one save.
  const save = (name: string, value: number) => {
    if (queryClient.isMutating({ mutationKey: queryKeys.knobSave() }) === 0) setMutation.mutate({ name, value });
  };

  /** A belief's row shows what the planner uses, "—" without an answer; any other knob its own value. */
  const valueOf = (knob: Knob) => {
    if (!beliefOfKnob(knob.name)) return knob.value;
    const belief = beliefNow(read, knob);
    return belief ? withUnit(belief.value, belief.unit) : "—";
  };

  const card = (knob: Knob, knobs: readonly Knob[]) => {
    const spec = beliefOfKnob(knob.name);
    const belief = beliefNow(read, knob);
    return (
      <KnobCard
        key={knob.name}
        knob={knob}
        text={drafts.textOf(knob)}
        open={drafts.isOpen(knob)}
        assumption={spec !== undefined}
        unit={spec?.unit}
        title={spec?.label}
        lines={spec && <BeliefLines read={read} belief={belief} />}
        reason={gate}
        saving={saving}
        onText={(text) => { drafts.setText(knob, text); }}
        onSave={save}
      >
        {spec && <BeliefNote knobs={knobs} />}
        {spec?.key === "creditsPerCycle" && read.state === "answered" && <FieldTable model={read.model} />}
        <KnobHistory events={events} knob={knob} userId={operator.userId} reason={gate} saving={saving} onRevert={save} />
      </KnobCard>
    );
  };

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
          <Mark knob={knob} open={drafts.isOpen(knob)} read={read} />
          <b className="lcars-autopilot-knobs__value">{valueOf(knob)}</b>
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
                      const count = `${section?.title ?? key} ${String(section?.count ?? 0)}`;
                      return key === "model" && measured !== null ? `${count} · ${String(measured)} measured` : count;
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
              {view.knob && card(view.knob, knobs)}
            </div>
          </div>
        )
      }
    </QueryState>
  );
}
