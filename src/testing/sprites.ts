/** The goods' sprites under `root`, in order, as "<sprite id> <px>" (meta#586). */
export const goodSprites = (root: Element): string[] =>
  [...root.querySelectorAll(".lcars-good > svg")].map((s) => `${s.getAttribute("data-sprite") ?? ""} ${s.getAttribute("width") ?? ""}`);
