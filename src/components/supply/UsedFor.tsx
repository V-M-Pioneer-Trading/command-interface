import { SupplyRead } from "./SupplyRead";
import { GoodsLine, type PickGood } from "./words";

/** One line of what is made directly from `good`; the same read as `MadeFrom`. A failed or unknown read says so there. */
export function UsedFor({ system, good, pick }: { system: string; good: string; pick: PickGood }) {
  return (
    <SupplyRead system={system} good={good}>
      {(read) => {
        const used = (read.usedFor ?? []).map((g) => g.symbol);
        return !read.known ? null : (
          <>
            <span className="lcars-supply__label">Used for</span>
            <p className="lcars-supply__line">{used.length > 0 ? <GoodsLine goods={used} pick={pick} /> : "Nothing the game makes."}</p>
          </>
        );
      }}
    </SupplyRead>
  );
}
