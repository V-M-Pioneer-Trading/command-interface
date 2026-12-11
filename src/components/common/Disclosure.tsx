import { useState, type ReactNode } from "react";
import { prettyDetail, type Detail } from "../../utils/eventLog";
import "./Disclosure.css";

/**
 * A button that shows `detail` whole and pretty printed under it and hides it again. The caller owns `open`, so it can
 * keep it across a re-render whatever the key does. The detail is built only while open (a 200 line log does not
 * stringify 200 details every read). An optional `heading` is drawn above the detail, only while open. `small` is the quieter look of a "Details" button inside a card.
 */
export function Disclosure({
  label,
  ariaLabel,
  heading,
  detail,
  open,
  onToggle,
  small = false,
}: {
  label: ReactNode;
  ariaLabel?: string;
  heading?: string;
  detail: Detail;
  open: boolean;
  onToggle: () => void;
  small?: boolean;
}) {
  return (
    <div className={`lcars-disclosure${small ? " lcars-disclosure--small" : ""}`}>
      <button type="button" className="lcars-disclosure__toggle" aria-label={ariaLabel} aria-expanded={open} onClick={onToggle}>
        {label}
      </button>
      {open && heading && <div className="lcars-disclosure__heading">{heading}</div>}
      {open && <pre className="lcars-disclosure__detail">{prettyDetail(detail)}</pre>}
    </div>
  );
}

/** The "Details" button of a problem card: it owns its open state, and `title` names the problem for a screen reader. */
export function ProblemDetails({ title, detail }: { title: string; detail: Detail }) {
  const [open, setOpen] = useState(false);
  return (
    <Disclosure small label="Details" ariaLabel={`Details: ${title}`} detail={detail} open={open} onToggle={() => { setOpen((o) => !o); }} />
  );
}
