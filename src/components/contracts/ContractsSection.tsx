import { useMemo, useState } from "react";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { agentService, type Contract } from "../../api/agentService";
import { refreshIfTimedOut } from "../../api/client";
import { automationService, type ContractDecision } from "../../api/automationService";
import { useAlerts } from "../../context/AlertContext";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { holdPress, settlePress, usePressGuard } from "../../hooks/pressGuard";
import { useContractDecisionsQuery, useKnobsQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { autopilotHref } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { JoinedButtons } from "../common/JoinedButtons";
import { Panel } from "../common/Panel";
import { PillButton } from "../common/PillButton";
import { QueryState } from "../common/QueryState";
import { ACCEPTED_REFRESHING_REASON, CHECKING_DECISION_REASON, DECISIONS_UNAVAILABLE_REASON, PRESS_UNCONFIRMED_REASON, notAcceptableWords, passedOverWords, pressErrorWords, waitingWords } from "./decisionWords";
import { formatWhen, type ContractGroups, type HistoryRow } from "./contractView";
import { useContractGroups } from "./useContractGroups";
import "./ContractsSection.css";

const VIEWS = ["now", "history"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, string> = { now: "Now", history: "History" };

const NOT_DELIVERED_REASON = "Deliver all required cargo first";
const PENDING_REASON = "Another contract action is still running";

const MIN_PROFIT_KNOB = "contract.minProfitThreshold";
const TASK_WEIGHT_KNOB = "contract.taskWeight";

interface Actions {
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

function Terms({ contract }: { contract: Contract }) {
  return (
    <ul className="lcars-contracts__terms">
      {(contract.terms.deliver ?? []).map((d, i) => (
        <li key={`${String(i)}-${d.tradeSymbol}-${d.destinationSymbol}`}>
          {d.tradeSymbol} → {d.destinationSymbol}: {d.unitsFulfilled}/{d.unitsRequired}
        </li>
      ))}
    </ul>
  );
}

function ContractCard({ contract, action }: { contract: Contract; action: React.ReactNode }) {
  const { onAccepted, onFulfilled } = contract.terms.payment;
  return (
    <li className="lcars-contracts__card">
      <div className="lcars-contracts__card-head">
        <span className="lcars-contracts__id">{contract.id.slice(0, 8)}</span>
        <span>{contract.type}</span>
      </div>
      <div className="lcars-contracts__payment">
        Pays {formatNumber(onAccepted)} cr on accept, {formatNumber(onFulfilled)} cr on fulfill
      </div>
      <Terms contract={contract} />
      {action}
    </li>
  );
}

function RunningCard({ contract, actions }: { contract: Contract; actions: Actions }) {
  // A contract with no deliver terms has nothing left to deliver, so Fulfill is open.
  const allDelivered = (contract.terms.deliver ?? []).every((d) => d.unitsFulfilled >= d.unitsRequired);
  const reason = actions.reason ?? (allDelivered ? undefined : NOT_DELIVERED_REASON);
  const waiting = waitingWords(actions.decisions.get(contract.id)?.waiting ?? null);
  return (
    <ContractCard
      contract={contract}
      action={
        <div className="lcars-contracts__foot">
          <span className="lcars-contracts__when">Due {formatWhen(contract.terms.deadline)}</span>
          {waiting !== null && <span className="lcars-contracts__waiting">{waiting}</span>}
          <PillButton
            accent="orange"
            disabled={actions.busy || !allDelivered}
            title={reason}
            onClick={() => { actions.onFulfill(contract.id); }}
          >
            Fulfill
          </PillButton>
        </div>
      }
    />
  );
}

/** The numbers behind a pass: what the autopilot saw when it declined the offer. */
function DecisionFacts({ decision }: { decision: ContractDecision }) {
  return (
    <dl className="lcars-contracts__decision">
      <div>
        <dt>Payment</dt>
        <dd>{formatNumber(decision.payment)} cr</dd>
      </div>
      <div>
        <dt>Expected cost</dt>
        <dd>{decision.expectedCost === null ? "—" : `${formatNumber(decision.expectedCost)} cr`}</dd>
      </div>
      <div>
        <dt>Expected profit</dt>
        <dd>{decision.expectedProfit === null ? "can't be worked" : `${formatNumber(decision.expectedProfit)} cr`}</dd>
      </div>
    </dl>
  );
}

function OfferedCard({ contract, actions }: { contract: Contract; actions: Actions }) {
  const decision = actions.decisions.get(contract.id);
  // An offer the autopilot holds a row for never reaches the direct agent-service Accept. A `declined` row goes through the
  // press endpoint; an `accepted` row (the press landed and the contracts list has not caught up) has nothing left to press.
  if (decision?.status === "accepted") {
    return (
      <ContractCard
        contract={contract}
        action={
          <div className="lcars-contracts__foot">
            <span className="lcars-contracts__when">Accept by {formatWhen(contract.deadlineToAccept)}</span>
            <PillButton accent="green" disabled title={actions.gate ?? ACCEPTED_REFRESHING_REASON}>
              Accept
            </PillButton>
          </div>
        }
      />
    );
  }
  if (decision?.status === "declined") {
    const notAcceptable = notAcceptableWords(decision);
    const unconfirmed = actions.unconfirmed.has(contract.id);
    return (
      <ContractCard
        contract={contract}
        action={
          <>
            <DecisionFacts decision={decision} />
            <p className="lcars-contracts__passed">{passedOverWords(decision.reason)}</p>
            <div className="lcars-contracts__foot">
              <span className="lcars-contracts__when">
                Accept by {formatWhen(decision.acceptBy ?? contract.deadlineToAccept)} · Due {formatWhen(contract.terms.deadline)}
              </span>
              <PillButton
                accent="green"
                disabled={actions.busy || notAcceptable !== undefined || unconfirmed}
                title={actions.reason ?? notAcceptable ?? (unconfirmed ? PRESS_UNCONFIRMED_REASON : undefined)}
                onClick={() => { actions.onAcceptAnyway(contract.id); }}
              >
                Accept anyway
              </PillButton>
            </div>
          </>
        }
      />
    );
  }
  return (
    <ContractCard
      contract={contract}
      action={
        <div className="lcars-contracts__foot">
          <span className="lcars-contracts__when">Accept by {formatWhen(contract.deadlineToAccept)}</span>
          <PillButton
            accent="green"
            disabled={actions.busy || actions.decisionsReason !== undefined}
            title={actions.reason ?? actions.decisionsReason}
            onClick={() => { actions.onAccept(contract.id); }}
          >
            Accept
          </PillButton>
        </div>
      }
    />
  );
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

function Lists({ groups, actions }: { groups: ContractGroups; actions: Actions }) {
  const { running, offered, total } = groups;
  const nothing = running.length === 0 && offered.length === 0;
  return (
    <div className="lcars-contracts__lists">
      {nothing ? (
        <Panel title="Today" accent="lavender" className="lcars-contracts__today">
          {total === 0 ? (
            <>
              <h3 className="lcars-contracts__empty-title">No contracts</h3>
              <p className="lcars-contracts__note">
                The autopilot looks for new contracts right before every assignment and takes any that clears the minimum profit.
              </p>
            </>
          ) : (
            <h3 className="lcars-contracts__empty-title">No contract is running or offered</h3>
          )}
        </Panel>
      ) : (
        <>
          <Panel title="Running" accent="blue">
            {running.length === 0 ? (
              <p className="lcars-contracts__note">No contract is running.</p>
            ) : (
              <ul className="lcars-contracts__cards">
                {running.map((c) => (
                  <RunningCard key={c.id} contract={c} actions={actions} />
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Offered" accent="tan">
            {offered.length === 0 ? (
              <p className="lcars-contracts__note">No contract is offered.</p>
            ) : (
              <ul className="lcars-contracts__cards">
                {offered.map((c) => (
                  <OfferedCard key={c.id} contract={c} actions={actions} />
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </div>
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

function HistoryTable({ rows }: { rows: HistoryRow[] }) {
  return (
    <Panel title="History" accent="tan" className="lcars-contracts__history">
      {rows.length === 0 ? (
        <>
          <h3 className="lcars-contracts__empty-title">No contract has finished yet</h3>
          <p className="lcars-contracts__note">A row appears when one is fulfilled or expires.</p>
        </>
      ) : (
        <table className="lcars-contracts__table">
          <thead>
            <tr>
              <th scope="col">Contract</th>
              <th scope="col">Due</th>
              <th scope="col">Paid (cr)</th>
              <th scope="col">Outcome</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ contract, outcome, paid }) => (
              <tr key={contract.id}>
                <td>
                  <span className="lcars-contracts__id">{contract.id.slice(0, 8)}</span>
                  <ul className="lcars-contracts__terms">
                    {(contract.terms.deliver ?? []).map((d, i) => (
                      <li key={`${String(i)}-${d.tradeSymbol}-${d.destinationSymbol}`}>
                        {formatNumber(d.unitsRequired)} × {d.tradeSymbol} → {d.destinationSymbol}
                      </li>
                    ))}
                  </ul>
                </td>
                <td>{formatWhen(contract.terms.deadline)}</td>
                <td>{formatNumber(paid)}</td>
                <td>{outcome === "fulfilled" ? "Fulfilled" : "Expired"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

/**
 * `#/contracts`: what runs and what is offered (Now), and what finished (History). Accept and fulfill are one click
 * each: both disabled while either runs and without `fleet:control` (the reason in `title`).
 * Where a contract belongs is `contractGroups`' rule at the shared clock's time, the menu's count included.
 */
export function ContractsSection() {
  const { pushAlert } = useAlerts();
  const queryClient = useQueryClient();
  const operator = useOperator();
  const { getToken } = operator;
  const { read } = useContractGroups();
  const [view, setView] = useState<View>("now");
  const gate = gateReason(operator, SCOPE_FLEET_CONTROL);
  // The decisions read is public (meta#199): it is sent for a visitor too, so the passed-over numbers show signed out.
  // The plain Accept (agent-service direct) is open only once the read has answered with a list, and only for an offer with
  // no row in it: a read in flight, failed or 404 closes it, because the offer may already be passed over and the plain call
  // skips the press endpoint's refusals and the operator entry. Data kept through a failed background refetch still counts.
  const decisionsQuery = useContractDecisionsQuery();
  const decisionList = decisionsQuery.data;
  const decisions = useMemo(() => new Map((decisionList ?? []).map((d) => [d.contractId, d])), [decisionList]);
  const decisionsReason =
    Array.isArray(decisionList) ? undefined : decisionsQuery.isLoading ? CHECKING_DECISION_REASON : DECISIONS_UNAVAILABLE_REASON;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.contracts() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.agent() });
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
    onSuccess: invalidate,
    onError: (err: Error) => {
      refreshIfTimedOut(err, invalidate);
      pushAlert(err.message || "Failed to accept contract");
    },
  });
  const fulfillMutation = useMutation({
    mutationFn: async (contractId: string) => agentService.fulfillContract(contractId, await getToken()),
    onSuccess: invalidate,
    onError: (err: Error) => {
      refreshIfTimedOut(err, invalidate);
      pushAlert(err.message || "Failed to fulfill contract");
    },
  });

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

  return (
    <div className="lcars-contracts">
      <Strip view={view} onView={setView} groups={read.data} />
      {view === "now" ? (
        <div className="lcars-contracts__now">
          <QueryState query={read}>
            {(groups) => <Lists groups={groups} actions={actions} />}
          </QueryState>
          <AcceptRules />
        </div>
      ) : (
        <QueryState query={read}>
          {(groups) => <HistoryTable rows={groups.history} />}
        </QueryState>
      )}
    </div>
  );
}
