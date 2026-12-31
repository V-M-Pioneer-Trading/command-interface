import { shipHref } from "../../routing/route";
import "./RepairLink.css";

/** The way to the fix of a worn ship (meta#528): its Parts tool, where Repair is. */
export function RepairLink({ symbol, lead }: { symbol: string; lead?: string }) {
  return (
    <a className="lcars-repair-link" href={shipHref(symbol, "parts")}>
      {lead === undefined ? "" : `${lead} · `}Repair in Parts ›
    </a>
  );
}
