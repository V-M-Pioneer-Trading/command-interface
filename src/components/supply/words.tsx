import { Fragment, type ReactNode } from "react";

/** A named good as the screen offers it: a button that picks it, a link to it, or its words. */
export type PickGood = (good: string) => ReactNode;

/** The goods of one line, comma between them. */
export function GoodsLine({ goods, pick }: { goods: readonly string[]; pick: PickGood }) {
  return goods.map((symbol, i) => (
    <Fragment key={symbol}>
      {i > 0 && ", "}
      {pick(symbol)}
    </Fragment>
  ));
}
