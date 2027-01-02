import { useId } from "react";
import { GoodName } from "../common/GoodName";
import type { Contract, ContractMoney } from "../../api/agentService";
import type { ContractDecision } from "../../api/automationService";
import { shipHref } from "../../routing/route";
import { formatNumber } from "../../utils/formatNumber";
import { PillButton } from "../common/PillButton";
import { ACCEPTED_REFRESHING_REASON, PRESS_UNCONFIRMED_REASON, lossWords, notAcceptableWords, passedOverWords, waitingWords } from "./decisionWords";
import { formatWhen, historyFacts, moneyOf, type HistoryRow, type DecisionsById, type Money } from "./contractView";
import type { Actions } from "./ContractsSection";

const NOT_DELIVERED_REASON = "Deliver all required cargo first";

const cr = (v: number | string) => (typeof v === "number" ? `${formatNumber(v)} cr` : v);
/** Spending is 0 or less on the wire and shown without its sign; `null` is unknown. */
const spentWords = (spent: number | null) => (spent === null ? "—" : cr(Math.abs(spent)));

/** The one button of a card, and under it, as text, why it is disabled (the same words as its `title`). */
export function ActionButton({ accent, label, disabled, reason, onClick }: { accent: "green" | "orange"; label: string; disabled: boolean; reason: string | undefined; onClick?: () => void }) {
  const reasonId = useId();
  return (
    <div className="lcars-contracts__action">
      <PillButton accent={accent} disabled={disabled} title={reason} describedBy={disabled && reason !== undefined ? reasonId : undefined} {...(onClick ? { onClick } : {})}>
        {label}
      </PillButton>
      {disabled && reason !== undefined && (
        <p id={reasonId} className="lcars-contracts__reason">
          {reason}
        </p>
      )}
    </div>
  );
}

function Cell({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const COVERS_NOTE = {
  rest: "What was already spent on goods is not counted.",
  either: "If goods were already bought, what they cost may not be counted.",
};

function MoneyCells({ money, spent }: { money: Money; spent?: number | null }) {
  const ofRest = money.covers === "rest" ? " of the rest" : "";
  return (
    <>
      <dl className="lcars-contracts__money">
        <Cell name="Paid on accept" value={cr(money.onAccepted)} />
        <Cell name="Paid on fulfil" value={cr(money.onFulfilled)} />
        {spent !== undefined && <Cell name="Spent so far" value={spentWords(spent)} />}
        <Cell name={`Expected cost${ofRest}`} value={cr(money.expectedCost)} />
        <Cell name={`Expected profit${ofRest}`} value={cr(money.expectedProfit)} />
      </dl>
      {money.covers !== undefined && <p className="lcars-contracts__passed">{COVERS_NOTE[money.covers]}</p>}
    </>
  );
}

function Terms({ contract }: { contract: Contract }) {
  return (
    <ul className="lcars-contracts__terms">
      {(contract.terms.deliver ?? []).map((d, i) => (
        <li key={`${String(i)}-${d.tradeSymbol}-${d.destinationSymbol}`}>
          <GoodName symbol={d.tradeSymbol} size={24} /> → {d.destinationSymbol}: {d.unitsFulfilled}/{d.unitsRequired}
        </li>
      ))}
    </ul>
  );
}

function Shell({ contract, children }: { contract: Contract; children: React.ReactNode }) {
  return (
    <section className="lcars-contracts__card" aria-label="Picked contract">
      <h3 className="lcars-contracts__card-head">{contract.type} contract {contract.id.slice(0, 8)}</h3>
      {children}
    </section>
  );
}

/** Who flies a running contract, from the task read, or why nobody does. */
function ShipLine({ ships, decision }: { ships: readonly string[] | undefined; decision: ContractDecision | undefined }) {
  if (ships === undefined) {
    return (
      <p className="lcars-contracts__ship">
        —<span className="lcars-contracts__sub">Ship tasks not read</span>
      </p>
    );
  }
  if (ships.length === 0) return <p className="lcars-contracts__ship">{waitingWords(decision?.waiting ?? null, decision?.operatorAccepted ?? false) ?? "No ship works it yet"}</p>;
  return (
    <p className="lcars-contracts__ship">
      Flown by{" "}
      {ships.map((symbol, i) => (
        <span key={symbol}>
          {i > 0 && ", "}
          <a href={shipHref(symbol)}>{symbol}</a>
        </span>
      ))}
    </p>
  );
}

export function RunningCard({ contract, actions, ships, spent }: { contract: Contract; actions: Actions; ships: readonly string[] | undefined; spent: number | null }) {
  // A contract with no deliver terms has nothing left to deliver, so Fulfill is open.
  const allDelivered = (contract.terms.deliver ?? []).every((d) => d.unitsFulfilled >= d.unitsRequired);
  const reason = actions.reason ?? (allDelivered ? undefined : NOT_DELIVERED_REASON);
  return (
    <Shell contract={contract}>
      <p className="lcars-contracts__when">Due {formatWhen(contract.terms.deadline)}</p>
      <Terms contract={contract} />
      <ShipLine ships={ships} decision={actions.decisions.get(contract.id)} />
      <MoneyCells
        money={moneyOf(contract, actions.decisionsReason === undefined ? actions.decisions : undefined, (ships?.length ?? 0) > 0)}
        spent={spent}
      />
      <ActionButton accent="orange" label="Fulfill" disabled={actions.busy || !allDelivered} reason={reason} onClick={() => { actions.onFulfill(contract.id); }} />
    </Shell>
  );
}

export function OfferedCard({ contract, actions, saysNext }: { contract: Contract; actions: Actions; saysNext: boolean }) {
  const decision = actions.decisions.get(contract.id);
  const money = <MoneyCells money={moneyOf(contract, actions.decisionsReason === undefined ? actions.decisions : undefined)} />;
  const acceptBy = decision?.status === "declined" ? (decision.acceptBy ?? contract.deadlineToAccept) : contract.deadlineToAccept;
  const when = (
    <p className="lcars-contracts__when">
      Accept by {formatWhen(acceptBy)} · Due {formatWhen(contract.terms.deadline)}
    </p>
  );
  // An offer the autopilot holds a row for never reaches the direct agent-service Accept. A `declined` row goes through the
  // press endpoint; an `accepted` row (the press landed and the contracts list has not caught up) has nothing left to press.
  if (decision?.status === "accepted") {
    return (
      <Shell contract={contract}>
        {when}
        <Terms contract={contract} />
        {money}
        <ActionButton accent="green" label="Accept" disabled reason={actions.gate ?? ACCEPTED_REFRESHING_REASON} />
      </Shell>
    );
  }
  if (decision?.status === "declined") {
    const notAcceptable = notAcceptableWords(decision);
    const unconfirmed = actions.unconfirmed.has(contract.id);
    const loss = lossWords(decision);
    return (
      <Shell contract={contract}>
        {when}
        <Terms contract={contract} />
        {money}
        <p className="lcars-contracts__passed">{passedOverWords(decision.reason)}</p>
        {loss !== undefined && <p className="lcars-contracts__passed">{loss}</p>}
        {/* A passed-over offer holds the one place until it lapses (meta#512). */}
        {saysNext && <p className="lcars-contracts__passed">The next contract can be requested after {formatWhen(acceptBy)}</p>}
        <ActionButton
          accent="green"
          label="Accept anyway"
          disabled={actions.busy || notAcceptable !== undefined || unconfirmed}
          reason={actions.reason ?? notAcceptable ?? (unconfirmed ? PRESS_UNCONFIRMED_REASON : undefined)}
          onClick={() => { actions.onAcceptAnyway(contract.id); }}
        />
      </Shell>
    );
  }
  return (
    <Shell contract={contract}>
      {when}
      <Terms contract={contract} />
      {money}
      <ActionButton
        accent="green"
        label="Accept"
        disabled={actions.busy || actions.decisionsReason !== undefined}
        reason={actions.reason ?? actions.decisionsReason}
        onClick={() => { actions.onAccept(contract.id); }}
      />
    </Shell>
  );
}

/** A finished contract: what was delivered and paid, what was spent and the difference (the money ledger, `made`), the expected profit where one is stored. */
export function HistoryCard({ row, decisions, made }: { row: HistoryRow; decisions: DecisionsById; made: ContractMoney | undefined }) {
  const facts = historyFacts(row, decisions);
  return (
    <Shell contract={row.contract}>
      <p className="lcars-contracts__when">Due {formatWhen(row.contract.terms.deadline)}</p>
      <ul className="lcars-contracts__terms">
        {facts.delivered.map((d, i) => (
          <li key={`${String(i)}-${d.tradeSymbol}-${d.destinationSymbol}`}>
            <GoodName symbol={d.tradeSymbol} size={24} /> → {d.destinationSymbol}: {d.unitsFulfilled}/{d.unitsRequired}
          </li>
        ))}
      </ul>
      <dl className="lcars-contracts__money">
        <Cell name="Outcome" value={row.outcome === "fulfilled" ? "Fulfilled" : "Ran out"} />
        <Cell name="Paid" value={cr(facts.paid)} />
        <Cell name="Spent" value={spentWords(made?.spent ?? null)} />
        <Cell name="Difference" value={cr(made?.net ?? "—")} />
        <Cell name="Expected profit" value={cr(facts.expectedProfit)} />
      </dl>
    </Shell>
  );
}
