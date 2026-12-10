import type { WorkKind } from "./fleetView";
import "./KindDot.css";

/** A kind of work is one small square in one colour everywhere (design.md "Kinds of work"). */
export function KindDot({ kind }: { kind: WorkKind }) {
  return <span aria-hidden="true" className={`lcars-kind-dot lcars-kind-dot--${kind}`} />;
}
