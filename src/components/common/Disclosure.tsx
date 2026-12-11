import { useState, type ReactNode } from "react";
import { prettyDetail } from "../../utils/eventLog";
import "./Disclosure.css";

/**
 * A button that shows `detail` whole and pretty printed under it, and hides it again. The detail is built only while
 * it is open (a 200 line log does not stringify 200 details every read). Its state lives in the component, so a caller
 * keeps it open across a re-render by keeping the `key`.
 */
export function Disclosure({ label, detail, className }: { label: ReactNode; detail: Record<string, unknown>; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`lcars-disclosure${className ? ` ${className}` : ""}`}>
      <button
        type="button"
        className="lcars-disclosure__toggle"
        aria-expanded={open}
        onClick={() => { setOpen((o) => !o); }}
      >
        {label}
      </button>
      {open && <pre className="lcars-disclosure__detail">{prettyDetail(detail)}</pre>}
    </div>
  );
}
