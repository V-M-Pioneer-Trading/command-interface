import "./KindDot.css";

/** A kind of work (a `WorkKind`; the System map passes its caller's opaque kind strings) is one small square in one colour everywhere (design.md "Kinds of work"). */
export function KindDot({ kind }: { kind: string }) {
  return <span aria-hidden="true" className={`lcars-kind-dot lcars-kind-dot--${kind}`} />;
}
