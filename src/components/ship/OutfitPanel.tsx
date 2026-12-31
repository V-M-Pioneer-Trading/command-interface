import { useState } from "react";
import { GoodName } from "../common/GoodName";
import type { ShipAction, ShipActions } from "../../hooks/useShipActions";
import { PillButton } from "../common/PillButton";
import { holdParts, removeControl, type Control, type OutfitContext, type PartKind } from "./outfit";

/** What the picked part of the Parts tool offers: take the installed part out, or put a hold part in. */
export type OutfitTarget =
  | { op: "remove"; kind: PartKind; index: number; symbol: string; name: string }
  | { op: "install"; kind: PartKind };

const feeWords = (fee: number | undefined) => (fee === undefined ? "fee shown after" : `fee ${fee.toLocaleString()} credits`);

const actionOf = (op: "install" | "remove", kind: PartKind, symbol: string, name: string): ShipAction => ({
  kind: `${op}${kind === "module" ? "Module" : "Mount"}` as const,
  symbol,
  name,
});

/**
 * One outfitting control: the button, why it is off (as text and as `title`), the fee before the click, and, unless the
 * fee is known to be 0, an inline Confirm. Every render re-reads the control, so a Confirm for a control that went off
 * (busy, a lock, a new read) is not there to press. One click on Confirm sends one call; the caller resets the pick.
 */
function Step({ id, label, summary, control, open, setOpen, run }: {
  id: string;
  label: string;
  summary: string;
  control: Control;
  open: string | null;
  setOpen: (id: string | null) => void;
  run: () => void;
}) {
  const asking = open === id && control.enabled;
  return (
    <div className="lcars-outfit__step">
      <PillButton
        accent="tan"
        disabled={!control.enabled}
        title={control.reason ?? undefined}
        expanded={control.enabled ? asking : undefined}
        onClick={() => { if (control.fee === 0) run(); else setOpen(asking ? null : id); }}
      >
        {label}
      </PillButton>
      <span className="lcars-outfit__fee">{feeWords(control.fee)}</span>
      {control.note !== null && <span className="lcars-outfit__note">{control.note}</span>}
      {control.reason !== null && <span className="lcars-outfit__why">{control.reason}</span>}
      {asking && (
        <span className="lcars-outfit__confirm">
          {summary} · {feeWords(control.fee)}
          <PillButton accent="orange" onClick={run}>Confirm</PillButton>
          <PillButton accent="tan" onClick={() => { setOpen(null); }}>Cancel</PillButton>
        </span>
      )}
    </div>
  );
}

export function OutfitPanel({ ctx, target, actions, onDone }: { ctx: OutfitContext; target: OutfitTarget; actions: ShipActions; onDone: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  // The Confirm closes the moment it is pressed, so a failed call (which may still have gone through) never leaves it open to press again.
  const run = (action: ShipAction) => () => { setOpen(null); actions.act(action, onDone); };

  if (target.op === "remove") {
    const control = removeControl(ctx, target.kind, target.index);
    return (
      <div className="lcars-outfit">
        <Step
          id={`remove:${target.symbol}`}
          label="Remove to hold"
          summary={`Remove ${target.name}`}
          control={control}
          open={open}
          setOpen={setOpen}
          run={run(actionOf("remove", target.kind, target.symbol, target.name))}
        />
      </div>
    );
  }

  const parts = holdParts(ctx, target.kind);
  if (parts.length === 0) return <p className="lcars-ship__hint">Nothing in the hold for this slot</p>;
  return (
    <ul className="lcars-outfit" aria-label="Parts in the hold">
      {parts.map((p) => (
        <li key={p.symbol} className="lcars-outfit__part">
          <span className="lcars-outfit__name">
            <GoodName symbol={p.symbol} size={24}>{p.name}</GoodName>
          </span>
          <Step
            id={p.symbol}
            label="Install"
            summary={`Install ${p.name}`}
            control={p}
            open={open}
            setOpen={setOpen}
            run={run(actionOf("install", target.kind, p.symbol, p.name))}
          />
        </li>
      ))}
    </ul>
  );
}
