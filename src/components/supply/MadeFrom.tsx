import { useSupplyChainQuery } from "../../hooks/queries";
import { shipOrPartId } from "../common/shipOrPartId";
import { goodSpriteId } from "../../map/sprites/goods";
import { placeHref } from "../../routing/route";
import { shortSymbol } from "../../utils/spaceTraders";
import { MINED_GOODS, RAW_WORDS, inputsOf, supplyTree, type SupplyNode } from "../../utils/supplyChain";
import type { PickGood } from "./words";
import "./supply.css";

/** What `good` is made from, nested down to the raw goods, each with the stored markets of `system` that make it (meta#523). */
export function MadeFrom({ system, good, pick }: { system: string; good: string; pick: PickGood }) {
  const query = useSupplyChainQuery(system, good);
  if (query.isError) return <p className="lcars-query-state lcars-query-state--error" role="alert">{query.error.message}</p>;
  const read = query.data;
  if (read === undefined) return null;
  if (!read.known) return <p className="lcars-supply__note">What it is made from is not known yet.</p>;
  // The service answers any symbol as one nothing is made into. A real good is in the chain, traded somewhere or has art.
  const traded = read.goods.some((g) => (g.exportedBy?.length ?? 0) > 0 || (g.importedBy?.length ?? 0) > 0);
  const nothingKnown = (read.usedFor ?? []).length === 0 && read.goods.every((g) => (g.madeFrom?.length ?? 0) === 0) && !traded;
  if (nothingKnown && !MINED_GOODS.has(good) && goodSpriteId(good) === null) {
    // A frame, part or ship has no goods art but is real: the ship art knows it, the chain says nothing about it.
    return <p className="lcars-supply__note">{shipOrPartId(good) === null ? `${good} is not a known good.` : `Nothing is known about what ${good} is made from.`}</p>;
  }
  if (inputsOf(good, read.goods)?.length === 0) return <p className="lcars-supply__note">{RAW_WORDS}</p>;
  const stored = read.marketsStored !== 0;
  const links = (symbols: readonly string[]) =>
    symbols.map((w, i) => (
      <span key={w}>
        {i > 0 && ", "}
        <a className="lcars-supply__market" href={placeHref(system, w)}>{shortSymbol(w, system)}</a>
      </span>
    ));
  const where = (node: SupplyNode) => {
    const made = read.goods.find((g) => g.symbol === node.symbol)?.exportedBy ?? [];
    if (node.raw) return <>{RAW_WORDS}{made.length > 0 && <> · sold at {links(made)}</>}</>;
    if (node.again) return "Inputs listed above";
    if (!stored) return null;
    return made.length > 0 ? <>Made at {links(made)}</> : `No stored market of ${system} makes it`;
  };
  const list = (nodes: SupplyNode[], label?: string) => (
    <ul className="lcars-supply__list" aria-label={label}>
      {nodes.map((node) => (
        <li key={node.symbol}>
          <div className={`lcars-supply__item${node.raw ? " lcars-supply__item--raw" : ""}`}>
            {pick(node.symbol)}
            <span className="lcars-supply__where">{where(node)}</span>
          </div>
          {node.inputs.length > 0 && list(node.inputs)}
        </li>
      ))}
    </ul>
  );
  return (
    <>
      {!stored && <p className="lcars-supply__note">Where it is made in {system} is not stored yet.</p>}
      {list(supplyTree(good, read.goods), `Inputs of ${good}`)}
      {read.truncated && <p className="lcars-supply__note">The list was cut.</p>}
    </>
  );
}
