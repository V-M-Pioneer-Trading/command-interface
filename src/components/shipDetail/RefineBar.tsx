import { useState } from "react";
import { REFINE_PRODUCTS, type RefineProduct } from "../../api/fleetService";
import { PillButton } from "../common/PillButton";

/** Refine on the Cargo tab (meta#344): pick the product, then one press. `reason` is why it is disabled now (`handReason`), or undefined. */
export function RefineBar({ reason, onRefine }: { reason: string | undefined; onRefine: (produce: RefineProduct) => void }) {
  const [product, setProduct] = useState<RefineProduct | "">("");
  const why = reason ?? (product === "" ? "Pick a product" : undefined);
  return (
    <div className="lcars-ship__actions">
      <span className="lcars-ship__label">Refine</span>
      <select
        aria-label="Product to refine"
        className="lcars-refine__select"
        value={product}
        onChange={(e) => { setProduct(REFINE_PRODUCTS.find((p) => p === e.target.value) ?? ""); }}
      >
        <option value="">Select product...</option>
        {REFINE_PRODUCTS.map((p) => (
          <option key={p} value={p}>{p}</option>
        ))}
      </select>
      <PillButton
        accent="violet"
        disabled={why !== undefined}
        title={why}
        onClick={() => { if (product !== "") onRefine(product); }}
      >
        Refine
      </PillButton>
    </div>
  );
}
