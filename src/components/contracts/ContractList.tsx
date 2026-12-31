import { formatNumber } from "../../utils/formatNumber";
import { GoodName } from "../common/GoodName";
import type { ShipsByContract } from "../../hooks/contractShips";
import { formatWhen, rowWord, type HistoryRow } from "./contractView";
import type { Contract } from "../../api/agentService";
import type { ContractDecision } from "../../api/automationService";

/** One contract's terms, as the list words them: what is to deliver and where to. */
function Deliver({ contract }: { contract: Contract }) {
  return (
    <span className="lcars-contracts__row-deliver">
      {(contract.terms.deliver ?? []).map((d, i) => (
        <span key={`${String(i)}-${d.tradeSymbol}-${d.destinationSymbol}`}>
          {formatNumber(d.unitsRequired)} × <GoodName symbol={d.tradeSymbol} size={24} /> → {d.destinationSymbol}
        </span>
      ))}
    </span>
  );
}

function Row({ id, picked, onPick, children }: { id: string; picked: boolean; onPick: (id: string) => void; children: React.ReactNode }) {
  return (
    <li>
      <button type="button" className="lcars-contracts__row" aria-pressed={picked} onClick={() => { onPick(id); }}>
        {children}
      </button>
    </li>
  );
}

export interface NowRow {
  contract: Contract;
  kind: "running" | "offered";
}

/** Now: Running first, then Offered; each row says what, where to, the deadline that matters and its state as a word. */
export function NowList({
  rows,
  picked,
  onPick,
  ships,
  decisions,
}: {
  rows: readonly NowRow[];
  picked: string | null;
  onPick: (id: string) => void;
  ships: ShipsByContract;
  decisions: ReadonlyMap<string, ContractDecision>;
}) {
  return (
    <ul className="lcars-contracts__list" aria-label="Contracts now">
      {rows.map(({ contract, kind }) => (
        <Row key={contract.id} id={contract.id} picked={picked === contract.id} onPick={onPick}>
          <span className="lcars-contracts__id">{contract.id.slice(0, 8)}</span>
          {" "}
          <Deliver contract={contract} />
          {" "}
          <span className="lcars-contracts__row-when">
            {kind === "running" ? `Due ${formatWhen(contract.terms.deadline)}` : `Accept by ${formatWhen(contract.deadlineToAccept)}`}
          </span>
          {" "}
          <span className="lcars-contracts__word">
            {kind === "running" ? rowWord("running", ships === undefined ? undefined : (ships.get(contract.id) ?? []), undefined) : rowWord("offered", undefined, decisions.get(contract.id))}
          </span>
        </Row>
      ))}
    </ul>
  );
}

/** History: finished contracts, newest first, with what each paid and how it ended. */
export function HistoryList({ rows, picked, onPick }: { rows: readonly HistoryRow[]; picked: string | null; onPick: (id: string) => void }) {
  return (
    <ul className="lcars-contracts__list lcars-contracts__list--history" aria-label="Finished contracts">
      {rows.map(({ contract, outcome, paid }) => (
        <Row key={contract.id} id={contract.id} picked={picked === contract.id} onPick={onPick}>
          <span className="lcars-contracts__id">{contract.id.slice(0, 8)}</span>
          {" "}
          <Deliver contract={contract} />
          {" "}
          <span className="lcars-contracts__row-when">{formatWhen(contract.terms.deadline)}</span>
          {" "}
          <span className="lcars-contracts__paid">{formatNumber(paid)}</span>
          {" "}
          <span className="lcars-contracts__word">{outcome === "fulfilled" ? "Fulfilled" : "Ran out"}</span>
        </Row>
      ))}
    </ul>
  );
}
