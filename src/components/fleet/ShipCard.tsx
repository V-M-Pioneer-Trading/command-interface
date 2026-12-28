import type { Ship } from "../../api/agentService";
import { ShipLinks } from "../ship/ShipLinks";
import { GaugeCell } from "./GaugeCell";
import { KindDot } from "./KindDot";
import { failureWords, pinWords, whereSentence, workKindLabel, type FleetRow } from "./fleetView";

/** The card of the picked ship beside the Fleet table: what it is doing and the ways to it, never a control of it. */
export function ShipCard({ ship, row, pause }: { ship: Ship; row: FleetRow; pause: string | null }) {
  return (
    <section className="lcars-fleet__card" aria-label="Ship">
      <h3 className="lcars-fleet__card-title">{row.symbol}</h3>
      <p>{whereSentence(ship)}</p>
      <p>
        <KindDot kind={row.kind} />
        <span>{row.phase === null ? workKindLabel(row.kind) : `${workKindLabel(row.kind)} · ${row.phase}`}</span>
        {pause !== null && <span className="lcars-fleet__pause">{pause}</span>}
      </p>
      {row.failures > 0 && <p className="lcars-fleet__failed">{failureWords(row.failures)}</p>}
      {row.pinnedKind !== null && <p className="lcars-fleet__card-pin">{pinWords(row.pinnedKind, row.kind === "manual", row.unable)}</p>}
      <dl className="lcars-fleet__card-gauges">
        <dt>Fuel</dt>
        <dd><GaugeCell gauge={row.fuel} name="fuel" /></dd>
        <dt>Cargo</dt>
        <dd><GaugeCell gauge={row.cargo} name="cargo" /></dd>
      </dl>
      <ShipLinks ship={ship} />
    </section>
  );
}
