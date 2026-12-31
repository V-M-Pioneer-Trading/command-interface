import { SHIP_EARNINGS_HOURS, type Ship } from "../../api/agentService";
import { bigShipSpriteId } from "../../map/sprites/ships";
import { SpriteIcon } from "../common/SpriteIcon";
import { ShipLinks } from "../ship/ShipLinks";
import { GaugeCell } from "./GaugeCell";
import { KindDot } from "./KindDot";
import { EARNED_LIMIT, earnedWords } from "./earnedWords";
import { failureWords, pinWords, whereSentence, workKindLabel, type FleetRow } from "./fleetView";

/** The card of the picked ship beside the Fleet table: what it is doing and the ways to it, never a control of it. */
export function ShipCard({ ship, row, pause, earned }: { ship: Ship; row: FleetRow; pause: string | null; earned: number | null | undefined }) {
  return (
    <section className="lcars-fleet__card" aria-label="Ship">
      <h3 className="lcars-fleet__card-title">{row.symbol}</h3>
      <SpriteIcon id={bigShipSpriteId(ship.frame.symbol, ship.symbol, ship)} size={96} />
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
        <dt title={EARNED_LIMIT}>Earned, {SHIP_EARNINGS_HOURS} h</dt>
        <dd>{earnedWords(earned)}</dd>
      </dl>
      <ShipLinks ship={ship} />
    </section>
  );
}
