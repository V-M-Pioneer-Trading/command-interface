import { useEffect, useRef, useState } from "react";
import { skipToken, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, refreshIfTimedOut } from "../../api/client";
import { automationService, type ConstructionOrder, type ShipEvaluation, type ShipTask, type TaskKind } from "../../api/automationService";
import { SCOPE_FLEET_CONTROL, gateReason, useOperator } from "../../context/OperatorContext";
import { EVENT_LOG_LIMIT, useAutopilotStatusQuery, useShipTaskQuery } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { formatNumber } from "../../utils/formatNumber";
import { nonEmpty } from "../../utils/nonEmpty";
import { PillButton } from "../common/PillButton";
import { EvaluationWords } from "../fleet/EvaluationWords";
import { STATUS_WORDS, workKindLabel } from "../fleet/fleetView";
import { REFUSAL_WORDS, endWords } from "./assignWords";
import "./ShipAssign.css";

/** How long a card stays open before its proposal is read, so that picking through ships reads nothing. */
const OPEN_DELAY_MS = 300;

/** The work a button assigns, as the evaluation listed it. */
interface Work {
  kind: TaskKind;
  target: string;
}
type Press = Work & { proposal: boolean; stamp: string };

const workWords = (work: Work) => `${workKindLabel(work.kind)} ${work.target}`;
const orderWords = ({ tradeSymbol, market, units, estimatedCost }: ConstructionOrder) =>
  market === null
    ? ` · bring the ${formatNumber(units)} ${tradeSymbol} aboard`
    : ` · bring ${formatNumber(units)} ${tradeSymbol} from ${market} · about ${formatNumber(estimatedCost)} credits`;
const perHour = (n: number | undefined) => (n === undefined ? "" : ` · ${formatNumber(n)} credits/h`);

function useOpenFor(ms: number): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => { setOpen(true); }, ms);
    return () => { clearTimeout(timer); };
  }, [ms]);
  return open;
}

/**
 * The confirmed cycle this browser saw running on the ship, and how it ended once it no longer runs. The task read says
 * that it runs; only the event log says how it ended, read once then.
 */
function useCycleEnd(symbol: string, task: ShipTask | null | undefined, answered: boolean): string | null {
  const queryClient = useQueryClient();
  const seenKey = queryKeys.seenCycle(symbol);
  const { data: seen } = useQuery<{ cycle: string; kind: TaskKind }>({ queryKey: seenKey, queryFn: skipToken, gcTime: Infinity });
  const cycle = task?.cycleId ?? null;
  const kind = task?.taskKind;
  const running = task?.confirmedCycle === "running";
  useEffect(() => {
    if (running && cycle !== null && kind !== undefined) queryClient.setQueryData(queryKeys.seenCycle(symbol), { cycle, kind });
  }, [queryClient, symbol, running, cycle, kind]);
  // Still the row's cycle and still confirmed (running or interrupted): not over.
  const over = seen !== undefined && answered && !(cycle === seen.cycle && task?.confirmedCycle !== "none");
  const end = useQuery({
    queryKey: queryKeys.cycleEnd(symbol, seen?.cycle ?? ""),
    queryFn: async () => {
      const events = await automationService.getEvents(EVENT_LOG_LIMIT);
      const ended = events.find((e) => e.type === "cycle_ended" && (e.detail as { cycle?: unknown }).cycle === seen?.cycle);
      const outcome = (ended?.detail as { outcome?: unknown } | undefined)?.outcome;
      return typeof outcome === "string" ? outcome : null;
    },
    enabled: over,
    staleTime: Infinity,
  });
  const words = over && !end.isPending ? endWords(end.data ?? null, seen.kind) : null;
  // Once shown, the outcome goes with this opening of the card (a press drops it too).
  const shown = useRef(false);
  useEffect(() => { if (running) shown.current = false; else if (words !== null) shown.current = true; }, [running, words]);
  useEffect(() => () => { if (shown.current) queryClient.removeQueries({ queryKey: queryKeys.seenCycle(symbol) }); }, [queryClient, symbol]);
  return words;
}

/**
 * "Assign" for one ship (meta#485): in armed Shadow, the proposal and one button that confirms one cycle of it
 * (meta#484). The evaluation is read once when this opens, for an operator who may press; read again after a refusal and
 * after a cycle; never polled. With `list`, "Why this and not something else?" shows the same answer, each other option
 * with "Assign instead"; for everyone else that button reads, once per press, as before.
 */
function Assign({ symbol, list, carries }: { symbol: string; list: boolean; carries: boolean }) {
  const operator = useOperator();
  const queryClient = useQueryClient();
  const { data: status } = useAutopilotStatusQuery();
  const taskRead = useShipTaskQuery(symbol);
  const task = taskRead.data;
  const opened = useOpenFor(OPEN_DELAY_MS);
  const [asked, setAsked] = useState(false);

  const shadow = status?.status === "armed" && status.mode === "shadow";
  const running = task?.confirmedCycle === "running";
  const offer = shadow && !running && task?.manual !== true && taskRead.isFetched;
  const reason = gateReason(operator, SCOPE_FLEET_CONTROL);
  const possible = offer && reason === undefined;
  const eligible = possible && opened;

  // Counts the changes of `possible`: an answer is current only if it was read since the last one (a "Why this…" read
  // made during a cycle, in Live or on a manual ship is not offered afterwards).
  const [since, setSince] = useState({ possible, changes: 0 });
  if (since.possible !== possible) setSince({ possible, changes: since.changes + 1 });
  const evaluation = useQuery({
    queryKey: queryKeys.assignEvaluation(symbol, since.changes),
    queryFn: async () => (await automationService.getEvaluation([symbol])).find((e) => e.shipSymbol === symbol) ?? null,
    enabled: eligible,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const refreshTasks = () => queryClient.invalidateQueries({ queryKey: queryKeys.shipTasks() });
  const press = useMutation({
    mutationKey: queryKeys.assign(symbol),
    mutationFn: async (body: Press) => automationService.confirmCycle(symbol, body, await operator.getToken()),
    onSuccess: async ({ task: started }) => {
      await refreshTasks();
      if (started.cycleId !== null) queryClient.setQueryData(queryKeys.seenCycle(symbol), { cycle: started.cycleId, kind: started.taskKind });
    },
    onError: (err) => {
      refreshIfTimedOut(err, refreshTasks);
      if (err instanceof ApiError && err.status === 409) {
        void refreshTasks();
        void queryClient.invalidateQueries({ queryKey: queryKeys.autopilotStatus() });
        void evaluation.refetch();
      }
    },
  });
  const pressing = useIsMutating({ mutationKey: queryKeys.assign(symbol) }) > 0;
  const send = (body: Press) => {
    // The buttons shut only after a render; the mutation cache knows at once (meta#466).
    if (queryClient.isMutating({ mutationKey: queryKeys.assign(symbol) }) !== 0) return;
    void queryClient.resetQueries({ queryKey: queryKeys.seenCycle(symbol) });
    press.mutate(body);
  };
  const ended = useCycleEnd(symbol, task, taskRead.isSuccess);

  const failed = evaluation.isError ? (nonEmpty(evaluation.error.message) ?? "Evaluation failed") : null;
  // Only an answer that is current gives a button.
  const answer: ShipEvaluation | null | undefined = evaluation.isFetching || evaluation.isError ? undefined : evaluation.data;
  const stamp = answer?.stamp;
  const proposal = answer?.status === "evaluated" ? (answer.proposal ?? null) : null;
  const same = (a: Work) => a.kind === proposal?.kind && a.target === proposal.target;
  const others = answer?.status === "evaluated"
    ? [...answer.options.map((o) => ({ ...o, off: false })), ...(answer.offOptions ?? []).map((o) => ({ ...o, off: true }))].filter((o) => !same(o))
    : [];
  const scored = proposal === null ? undefined : [...(answer?.options ?? []), ...(answer?.offOptions ?? [])].find(same);

  const button = (words: string, work: Work | null, asProposal: boolean) => (
    <PillButton
      accent={asProposal ? "green" : "tan"}
      disabled={reason !== undefined || pressing || work === null || stamp === undefined}
      title={reason}
      {...(work !== null && !asProposal && { ariaLabel: `${words}: ${workWords(work)}` })}
      onClick={() => { if (work !== null && stamp !== undefined) send({ kind: work.kind, target: work.target, proposal: asProposal, stamp }); }}
    >
      {words}
    </PillButton>
  );

  const proposalBlock = () => {
    if (reason !== undefined) {
      return (
        <>
          {button("Assign", null, true)}
          <p className="lcars-assign__note">{reason}</p>
        </>
      );
    }
    if (failed !== null) return null;
    if (answer === undefined) return <p className="lcars-assign__note">Reading the proposal…</p>;
    if (answer !== null && answer.status !== "evaluated") return <p className="lcars-assign__note">{STATUS_WORDS[answer.status]}</p>;
    if (proposal === null) return <p className="lcars-assign__note">Nothing to assign now.</p>;
    return (
      <>
        <p>Proposal: {workWords(proposal)}{proposal.construction ? orderWords(proposal.construction) : perHour(scored?.creditsPerHour)}</p>
        {button("Assign", proposal, true)}
      </>
    );
  };

  // A contract ship sells what the contract does not ask for before it works it (meta#452).
  const sellsFirst =
    carries && offer && (proposal?.kind === "contract" || (asked && others.some((o) => o.kind === "contract")));

  const why = () => {
    setAsked(true);
    // The answer read on open is the one shown; without it, one read per press.
    if (!eligible || evaluation.data === undefined || evaluation.isError) void evaluation.refetch({ cancelRefetch: false });
  };

  return (
    <div className="lcars-assign">
      {running && (
        <p>
          {status?.status === "paused" ? "Confirmed cycle paused" : "Running one confirmed cycle"}:{" "}
          {workKindLabel(task.taskKind)} {task.contractId ?? task.asteroidWaypoint}
        </p>
      )}
      {task?.confirmedCycle === "interrupted" && (
        <p>
          Interrupted: the task is kept. In Shadow nothing is sent for it until it is assigned again; arming Live resumes
          it. Assigning other work ends it.
        </p>
      )}
      {ended !== null && !running && <p role="status">{ended}</p>}
      {offer && proposalBlock()}
      {sellsFirst && <p className="lcars-assign__note">Cargo aboard that the contract does not ask for is sold first.</p>}
      {press.isError && (
        <p role="alert">{REFUSAL_WORDS[press.error.message] ?? nonEmpty(press.error.message) ?? "Assigning failed"}</p>
      )}
      {list && (
        <PillButton
          accent="tan"
          disabled={evaluation.isFetching}
          title={evaluation.isFetching ? "Evaluating" : undefined}
          onClick={why}
        >
          Why this and not something else?
        </PillButton>
      )}
      {failed !== null && (asked || offer) && <p role="alert">{offer && reason === undefined ? `The proposal could not be read: ${failed}` : failed}</p>}
      {/* The card retries with "Why this…"; the ship screen has no such button. */}
      {!list && offer && reason === undefined && failed !== null && (
        <PillButton accent="tan" onClick={() => { void evaluation.refetch({ cancelRefetch: false }); }}>
          Read the proposal again
        </PillButton>
      )}
      {asked && answer && (
        <div className="lcars-assign__evaluation">
          <EvaluationWords evaluation={answer} />
          {offer && others.length > 0 && (
            <ul className="lcars-assign__others">
              {others.map((o) => (
                <li key={`${o.kind} ${o.target}`}>
                  <span>{workWords(o)}{perHour(o.creditsPerHour)}{o.off && " · off"}</span>
                  {button("Assign instead", o, false)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Keyed by the ship: an answer, a refusal or an open list is never shown for another. */
export function ShipAssign({ symbol, list = false, carries = false }: { symbol: string; list?: boolean; carries?: boolean }) {
  return <Assign key={symbol} symbol={symbol} list={list} carries={carries} />;
}
