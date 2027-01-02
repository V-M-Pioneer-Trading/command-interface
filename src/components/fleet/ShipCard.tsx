import { useQueryClient } from "@tanstack/react-query";
import { SHIP_EARNINGS_HOURS, type Ship } from "../../api/agentService";
import type { Knob } from "../../api/automationService";
import type { TaskRead } from "../../hooks/queries";
import { RoutineLine } from "../routine/RoutineLine";
import { useRoutineView } from "../routine/useRoutine";
import { queryKeys } from "../../hooks/queryKeys";
import { bigShipSpriteId } from "../../map/sprites/ships";
import { SpriteIcon } from "../common/SpriteIcon";
import { RepairLink } from "../ship/RepairLink";
import { ShipLinks } from "../ship/ShipLinks";
import { DEFAULT_CONDITION_PERCENT, SHIP_CONDITION_KNOB, partTitle, shipCondition } from "../ship/shipCondition";
import { GaugeCell } from "./GaugeCell";
import { KindDot } from "./KindDot";
import { EARNED_LIMIT, earnedWords } from "./earnedWords";
import { failureWords, pinWords, whereSentence, workKindLabel, type FleetRow } from "./fleetView";

/**
 * Frame, reactor and engine from the ships read (meta#528). The threshold is the knob's value if the knobs were read in
 * this session, else the service's default: the card reads nothing for it.
 */
function Condition({ ship }: { ship: Ship }) {
  const knobs = useQueryClient().getQueryData<Knob[]>(queryKeys.knobs());
  const threshold = knobs?.find((k) => k.name === SHIP_CONDITION_KNOB)?.value ?? DEFAULT_CONDITION_PERCENT;
  const parts = shipCondition(ship, threshold);
  const low = parts.filter((p) => p.low).map((p) => p.part);
  const last = low.pop();
  return (
    <>
      <p>
        Condition ·{" "}
        {parts.every((p) => p.percent === null)
          ? "—"
          : parts.map((p, i) => (
              <span key={p.part}>
                {i > 0 && " · "}
                <span className={p.low ? "lcars-fleet__low" : undefined}>
                  {p.part} {p.percent === null ? "—" : `${String(p.percent)} %`}
                </span>
              </span>
            ))}
      </p>
      {last !== undefined && (
        <RepairLink
          symbol={ship.symbol}
          lead={`${low.length === 0 ? partTitle(last) : `${low.map((p, i) => (i === 0 ? partTitle(p) : p)).join(", ")} and ${last}`} under ${String(threshold)} %`}
        />
      )}
    </>
  );
}

/** The card of the picked ship beside the Fleet table: what it is doing and the ways to it, never a control of it. */
export function ShipCard({
  ship,
  row,
  read,
  pause,
  earned,
}: {
  ship: Ship;
  row: FleetRow;
  read: TaskRead;
  pause: string | null;
  earned: number | null | undefined;
}) {
  const view = useRoutineView(read);
  // With a routine drawn, its Now line says the step, the pause and the failures.
  const steps = view?.type === "steps" ? view : null;
  return (
    <section className="lcars-fleet__card" aria-label="Ship">
      <h3 className="lcars-fleet__card-title">{row.symbol}</h3>
      <SpriteIcon id={bigShipSpriteId(ship.frame.symbol, ship.symbol, ship)} size={96} />
      <p>{whereSentence(ship)}</p>
      <p>
        <KindDot kind={row.kind} />
        <span>{steps !== null || row.phase === null ? workKindLabel(row.kind) : `${workKindLabel(row.kind)} · ${row.phase}`}</span>
        {steps === null && pause !== null && <span className="lcars-fleet__pause">{pause}</span>}
      </p>
      {steps && <RoutineLine view={steps} ship={ship} pause={pause} />}
      {view?.type === "note" && <p>{view.text}</p>}
      {steps === null && row.failures > 0 && <p className="lcars-fleet__failed">{failureWords(row.failures)}</p>}
      {row.pinnedKind !== null && <p className="lcars-fleet__card-pin">{pinWords(row.pinnedKind, row.kind === "manual", row.unable)}</p>}
      <dl className="lcars-fleet__card-gauges">
        <dt>Fuel</dt>
        <dd><GaugeCell gauge={row.fuel} name="fuel" /></dd>
        <dt>Cargo</dt>
        <dd><GaugeCell gauge={row.cargo} name="cargo" /></dd>
        <dt title={EARNED_LIMIT}>Earned, {SHIP_EARNINGS_HOURS} h</dt>
        <dd>{earnedWords(earned)}</dd>
      </dl>
      <Condition ship={ship} />
      <ShipLinks ship={ship} />
    </section>
  );
}
