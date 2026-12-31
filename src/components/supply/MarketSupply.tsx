import { useSupplyChainQuery } from "../../hooks/queries";
import { RAW_WORDS, inputsOf } from "../../utils/supplyChain";
import { GoodsLine, type PickGood } from "./words";
import "./supply.css";

interface Traded {
  exports?: readonly { symbol?: string }[];
  imports?: readonly { symbol?: string }[];
}

/**
 * On a market's good card (meta#523): what the market makes it from, or what it takes it in for. "Needed here to make"
 * names only goods this market exports. A good it only exchanges gets neither line, and no read.
 */
export function MarketSupply({ system, good, market, pick }: { system: string; good: string; market: Traded; pick: PickGood }) {
  const exported = (market.exports ?? []).flatMap((g) => (g.symbol === undefined ? [] : [g.symbol]));
  const makes = exported.includes(good);
  const takes = (market.imports ?? []).some((g) => g.symbol === good);
  const query = useSupplyChainQuery(system, good, makes || takes);
  if (!makes && !takes) return null;
  if (query.isError) return <p className="lcars-query-state lcars-query-state--error" role="alert">{query.error.message}</p>;
  const read = query.data;
  if (read === undefined) return null;
  if (!read.known) return <p className="lcars-supply__line">What it is made from and used for is not known yet.</p>;
  const from = inputsOf(good, read.goods) ?? [];
  const into = (read.usedFor ?? []).map((g) => g.symbol).filter((s) => exported.includes(s));
  return (
    <>
      {makes &&
        (from.length === 0 ? (
          <p className="lcars-supply__line">{RAW_WORDS}</p>
        ) : (
          <p className="lcars-supply__line">Made here from <GoodsLine goods={from} pick={pick} /></p>
        ))}
      {takes && into.length > 0 && (
        <p className="lcars-supply__line">Needed here to make <GoodsLine goods={into} pick={pick} /></p>
      )}
    </>
  );
}
