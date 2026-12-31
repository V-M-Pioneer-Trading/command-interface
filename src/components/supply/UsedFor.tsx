import { useSupplyChainQuery } from "../../hooks/queries";
import { GoodsLine, type PickGood } from "./words";

/** One line of what is made directly from `good`; the same read as `MadeFrom`, which says when it failed or is unknown. */
export function UsedFor({ system, good, pick }: { system: string; good: string; pick: PickGood }) {
  const read = useSupplyChainQuery(system, good).data;
  if (!read?.known) return null;
  const used = (read.usedFor ?? []).map((g) => g.symbol);
  return (
    <>
      <span className="lcars-supply__label">Used for</span>
      <p className="lcars-supply__line">{used.length > 0 ? <GoodsLine goods={used} pick={pick} /> : "Nothing the game makes."}</p>
    </>
  );
}
