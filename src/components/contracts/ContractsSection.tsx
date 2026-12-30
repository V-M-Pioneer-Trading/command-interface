import { useMemo, useState } from "react";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { agentService } from "../../api/agentService";
import { refreshIfTimedOut } from "../../api/client";
import { automationService, type ContractDecision } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { holdPress, settlePress, usePressGuard } from "../../hooks/pressGuard";
import { useContractDecisionsQuery, useContractEarningsQuery, useContractShips, useKnobsQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { autopilotHref } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { QueryState } from "../common/QueryState";
import { HistoryCard, OfferedCard, RunningCard } from "./ContractCard";
import { HistoryList, NowList, type NowRow } from "./ContractList";
import { CHECKING_DECISION_REASON, DECISIONS_UNAVAILABLE_REASON, pressErrorWords } from "./decisionWords";
import type { ContractGroups } from "./contractView";
import { NextContract } from "./NextContract";
import { isAnswered, nextContractLine } from "./nextContractWords";
import { useContractGroups } from "./useContractGroups";
import "./ContractsSection.css";

const VIEWS = ["now", "history"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, string> = { now: "Now", history: "History" };

const PENDING_REASON = "Another contract action is still running";

const MIN_PROFIT_KNOB = "contract.minProfitThreshold";
const TASK_WEIGHT_KNOB = "contract.taskWeight";

export interface Actions {
  /** Disabled while either mutation runs or without `fleet:control`; the reason is the `title` of a disabled button. */
  busy: boolean;
  reason: string | undefined;
  /** Why the operator may not act at all (signed out: the log-in text; no `fleet:control`: the scope's), before any other reason. */
  gate: string | undefined;
  onAccept: (contractId: string) => void;
  /** What the autopilot decided, by contract id; empty without `fleet:control`, while unread, on a failed read and on a 404. */
  decisions: ReadonlyMap<string, ContractDecision>;
  /** Why a plain Accept is closed: the decisions read has no answer (first read in flight, failed, 404). `undefined` once it has one. */
  decisionsReason: string | undefined;
  /** Contracts pressed whose decisions have not been read since the press started: their Accept anyway stays closed. */
  unconfirmed: ReadonlySet<string>;
  /** The hand accept: the one call of the press, to automation-service (not agent-service). */
  onAcceptAnyway: (contractId: string) => void;
  onFulfill: (contractId: string) => void;
}

/** The two knobs that decide what the autopilot accepts, read only. Its own read: a failing one never hides the contracts. */
function AcceptRules() {
  const knobsQuery = useKnobsQuery();
  return (
    <Panel title="What the autopilot accepts" accent="lavender" className="lcars-contracts__rules">
      <QueryState query={knobsQuery} empty="Knob values are unavailable." notConfigured="Knob values are unavailable.">
        {(knobs) => {
          const value = (name: string, unit: string) => {
            const knob = knobs.find((k) => k.name === name);
            return knob ? `${formatNumber(knob.value)}${unit}` : "—";
          };
          return (
            <dl className="lcars-contracts__knobs">
              <div className="lcars-contracts__knob">
                <dt>Minimum profit to accept</dt>
                <dd>{value(MIN_PROFIT_KNOB, " cr")}</dd>
              </div>
              <div className="lcars-contracts__knob">
                <dt>Weight against mining</dt>
                <dd>{value(TASK_WEIGHT_KNOB, "")}</dd>
              </div>
            </dl>
          );
        }}
      </QueryState>
      <a className="lcars-contracts__link" href={autopilotHref("knobs")}>
        Change in Knobs ›
      </a>
    </Panel>
  );
}

/** The title, the Now / History switch and the Running and Offered counts; the counts are drawn only for an answered read. */
function Strip({ view, onView, groups }: { view: View; onView: (next: View) => void; groups: ContractGroups | null | undefined }) {
  return (
    <div className="lcars-contracts__strip">
      <h2 className="lcars-contracts__title">Contracts</h2>
      {groups && (
        <span className="lcars-contracts__counts">
          Running {groups.running.length} · Offered {groups.offered.length}
        </span>
      )}
      <JoinedButtons label="Contracts view" options={VIEWS} value={view} labelOf={(v) => VIEW_LABEL[v]} onChange={onView} />
    </div>
  );
}

/** What is shown under the title for a view, in list order: the ids the pick may rest on. */
const shownIds = (view: View, groups: ContractGroups | undefined): string[] =>
  groups === undefined ? [] : view === "now" ? [...groups.running, ...groups.offered].map((c) => c.id) : groups.history.map((r) => r.contract.id);

/**
 * `#/contracts`: what runs and what is offered (Now), and what finished (History): a short list and the card of the
 * picked contract beside it. Accept and fulfill are one click each: both disabled while either runs and without
 * `fleet:control` (the reason in `title` and as text under the button).
 * Where a contract belongs is `contractGroups`' rule at the shared clock's time, the menu's count included.
 */
export function ContractsSection() {
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const operator = useOperator();
  const { getToken } = operator;
  const { read } = useContractGroups();
  const [view, setView] = useState<View>("now");
  // One stored pick. A view opens on its first row; a pick that is not in the shown list (it left, or the view changed) is
  // replaced by the first row in the same render. A poll that adds an earlier row never moves it.
  const [picked, setPicked] = useState<string | null>(null);
  const gate = gateReason(operator, SCOPE_FLEET_CONTROL);
  // The decisions read is public (meta#199): it is sent for a visitor too, so the passed-over numbers show signed out.
  // The plain Accept (agent-service direct) is open only once the read has answered with a list, and only for an offer with
  // no row in it: a read in flight, failed or 404 closes it, because the offer may already be passed over and the plain call
  // skips the press endpoint's refusals and the operator entry. Data kept through a failed background refetch still counts.
  const decisionsQuery = useContractDecisionsQuery();
  const decisionList = decisionsQuery.data === null ? null : decisionsQuery.data?.contracts;
  // What the autopilot does about the next contract (meta#512): only from a read that answered, never from old data.
  const nextContract = decisionsQuery.status === "success" ? decisionsQuery.data?.nextContract : undefined;
  const nextLine = nextContractLine(nextContract);
  const decisions = useMemo(() => new Map((decisionList ?? []).map((d) => [d.contractId, d])), [decisionList]);
  const decisionsReason =
    Array.isArray(decisionList) ? undefined : decisionsQuery.isLoading ? CHECKING_DECISION_REASON : DECISIONS_UNAVAILABLE_REASON;

  // The plain Accept and Fulfill stay pending until both reads were answered again: the button must not open on the old list.
  const invalidateBoth = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.contracts() }), queryClient.invalidateQueries({ queryKey: queryKeys.agent() })]);
  const invalidate = () => {
    void invalidateBoth();
  };
  // After a press the lists are read again and the press stays pending until they have: a stale row saying `acceptable` must
  // not re-enable the button (the backend refuses a second game call too, but nothing here should ask).
  // The decisions are refetched, not just invalidated: a read already in flight is cancelled, so one that began before the
  // press settled cannot be the read that releases the pressed contract (`pressGuard`).
  const refreshAfterPress = (contractId: string, others: readonly (readonly string[])[]) => {
    settlePress(contractId);
    return Promise.all([
      queryClient.refetchQueries({ queryKey: queryKeys.contractDecisions() }),
      ...others.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    ]);
  };
  // One press, one game call: the button is disabled while this runs (the refetch included) and a click that gets through anyway is refused in onAcceptAnyway.
  const handAcceptMutation = useMutation({
    mutationKey: queryKeys.contractHandAccept(),
    mutationFn: async (contractId: string) => automationService.acceptContractByHand(contractId, await getToken()),
    onSuccess: (_answer, contractId) =>
      refreshAfterPress(contractId, [queryKeys.contracts(), queryKeys.agent(), queryKeys.shipTasks()]),
    onError: (err: Error, contractId) => {
      pushAlert(pressErrorWords(err));
      // The row says what may be pressed next (a refused or unconfirmed press reads "outcome-pending" there): no blind retry.
      return refreshAfterPress(contractId, [queryKeys.contracts(), queryKeys.agent()]);
    },
  });
  // The pending press is read from the mutation cache, not this component's state: a remount while one runs still sees it.
  // What stays closed after it ended is `pressGuard`'s: a module value, not subject to the cache's gc.
  const presses = useMutationState({
    filters: { mutationKey: queryKeys.contractHandAccept() },
    select: (m) => m.state.status === "pending",
  });
  const handPending = presses.some(Boolean);
  const unconfirmed = usePressGuard();
  const acceptMutation = useMutation({
    mutationFn: async (contractId: string) => agentService.acceptContract(contractId, await getToken()),
    onSuccess: invalidateBoth,
    onError: (err: Error) => {
      refreshIfTimedOut(err, invalidate);
      pushAlert(err.message || "Failed to accept contract");
    },
  });
  const fulfillMutation = useMutation({
    mutationFn: async (contractId: string) => agentService.fulfillContract(contractId, await getToken()),
    onSuccess: invalidateBoth,
    onError: (err: Error) => {
      refreshIfTimedOut(err, invalidate);
      pushAlert(err.message || "Failed to fulfill contract");
    },
  });

  const groups = read.data ?? undefined;
  const ids = shownIds(view, groups);
  const first = ids[0];
  if (first !== undefined && (picked === null || !ids.includes(picked))) setPicked(first);
  const onView = (next: View) => {
    setView(next);
    setPicked(null);
  };
  // Who flies a contract: the shared task read, only while Now shows a running contract.
  const ships = useContractShips(view === "now" && groups !== undefined && groups.running.length > 0);
  // What each contract really cost and made (meta#477). Data of a failed refetch is not shown.
  const earnings = useContractEarningsQuery();
  const made = earnings.status === "success" ? earnings.data.contracts : [];
  const madeOf = (contractId: string) => made.find((c) => c.contractId === contractId);

  const actions: Actions = {
    busy: acceptMutation.isPending || handPending || fulfillMutation.isPending || gate !== undefined,
    reason: gate ?? (acceptMutation.isPending || handPending || fulfillMutation.isPending ? PENDING_REASON : undefined),
    gate,
    onAccept: acceptMutation.mutate,
    decisions,
    decisionsReason,
    unconfirmed,
    onAcceptAnyway: (contractId) => {
      if (queryClient.isMutating({ mutationKey: queryKeys.contractHandAccept() }) > 0) return;
      holdPress(contractId);
      handAcceptMutation.mutate(contractId);
    },
    onFulfill: fulfillMutation.mutate,
  };


  const nowRows: NowRow[] = groups === undefined ? [] : [...groups.running.map((contract) => ({ contract, kind: "running" as const })), ...groups.offered.map((contract) => ({ contract, kind: "offered" as const }))];
  const pickedNow = nowRows.find((r) => r.contract.id === picked);
  const pickedHistory = groups?.history.find((r) => r.contract.id === picked);
  const decisionsById = decisionsReason === undefined ? decisions : undefined;

  return (
    <div className="lcars-contracts">
      <Strip view={view} onView={onView} groups={groups} />
      {view === "now" ? (
        <div className="lcars-contracts__now">
          <div className="lcars-contracts__side">
            <QueryState query={read}>
              {(answered) =>
                nowRows.length === 0 ? (
                  <Panel title="Today" accent="lavender" className="lcars-contracts__today">
                    <h3 className="lcars-contracts__empty-title">
                      {answered.total === 0 ? "No contracts" : "No contract is running or offered"}
                    </h3>
                    {nextLine && <NextContract line={nextLine} />}
                  </Panel>
                ) : (
                  <NowList rows={nowRows} picked={picked} onPick={setPicked} ships={ships} decisions={decisions} />
                )
              }
            </QueryState>
            <AcceptRules />
          </div>
          {pickedNow &&
            (pickedNow.kind === "running" ? (
              <RunningCard
                key={pickedNow.contract.id}
                contract={pickedNow.contract}
                actions={actions}
                ships={ships === undefined ? undefined : (ships.get(pickedNow.contract.id) ?? [])}
                spent={madeOf(pickedNow.contract.id)?.spent ?? null}
              />
            ) : (
              <OfferedCard key={pickedNow.contract.id} contract={pickedNow.contract} actions={actions} saysNext={isAnswered(nextContract)} />
            ))}
        </div>
      ) : (
        <QueryState query={read}>
          {(answered) =>
            answered.history.length === 0 ? (
              <Panel title="History" accent="tan" className="lcars-contracts__today">
                <h3 className="lcars-contracts__empty-title">No contract has finished yet</h3>
                <p className="lcars-contracts__note">A row appears when one is fulfilled or expires.</p>
              </Panel>
            ) : (
              <div className="lcars-contracts__now">
                <div className="lcars-contracts__side">
                  <HistoryList rows={answered.history} picked={picked} onPick={setPicked} />
                </div>
                {pickedHistory && (
                  <HistoryCard key={pickedHistory.contract.id} row={pickedHistory} decisions={decisionsById} made={madeOf(pickedHistory.contract.id)} />
                )}
              </div>
            )
          }
        </QueryState>
      )}
    </div>
  );
}
