import { shipSpriteId } from "../../map/sprites/ships";
import { ShipSprite } from "../common/ShipSprite";
import { useMemo, useState } from "react";
import { useShipsQuery } from "../../hooks/queries";
import { useShipActions } from "../../hooks/useShipActions";
import { goBack, replaceRoute, type ShipTool } from "../../routing/route";
import { nonEmpty } from "../../utils/nonEmpty";
import type { Ship } from "../../api/agentService";
import { JoinedButtons } from "../common/JoinedButtons";
import { StatusPill } from "../common/StatusPill";
import { TransitTimer } from "../shipDetail/TransitTimer";
import { ManualControlButton } from "./ManualControlButton";
import { PinMark } from "./PinMark";
import { toolOf } from "./tools";
import { useShipFacts } from "./tools/facts";
import { useWork } from "./tools/useWork";
import { ShipRight } from "./ShipRight";

/** Up to this many ships the strip shows them as a joined group (which never wraps; the strip wraps its other items); more are a select. */
const MAX_SWITCHER_BLOCKS = 6;

function Strip({ ship, ships }: { ship: Ship; ships: readonly Ship[] }) {
  const status = ship.nav.status;

  return (
    <header className="lcars-ship__strip">
      <button type="button" className="lcars-ship__back" onClick={goBack}>‹ Back</button>
      {ships.length <= MAX_SWITCHER_BLOCKS ? (
        <JoinedButtons
          label="Switch ship"
          options={ships.map((s) => s.symbol)}
          value={ship.symbol}
          onChange={(symbol) => { replaceRoute({ kind: "ship", symbol }); }}
        />
      ) : (
        <select
          className="lcars-ship__switcher"
          aria-label="Switch ship"
          value={ship.symbol}
          onChange={(e) => { replaceRoute({ kind: "ship", symbol: e.target.value }); }}
        >
          {ships.map((s) => (
            <option key={s.symbol} value={s.symbol}>{s.symbol}</option>
          ))}
        </select>
      )}
      {status === "IN_TRANSIT" && (
        <span className="lcars-ship__transit">
          <StatusPill status={status} />
          <TransitTimer nav={ship.nav} />
        </span>
      )}
      <ManualControlButton symbol={ship.symbol} />
      <PinMark symbol={ship.symbol} />
      <h2 className="lcars-ship__title">
        <ShipSprite id={shipSpriteId(ship.frame.symbol, ship.symbol)} size={32} />
        {ship.symbol} · {nonEmpty(ship.frame.name) ?? ship.frame.symbol} · {nonEmpty(ship.registration.role) ?? "—"}
      </h2>
    </header>
  );
}

/** One ship, found: the top strip, the open tool in the middle and the right panel. Mount it with `key={symbol}`, so another ship starts on Fly again. */
export function ShipScreen({ ship, tool: openOn }: { ship: Ship; tool?: ShipTool | undefined }) {
  const actions = useShipActions(ship.symbol);
  const { data: fleet } = useShipsQuery();
  const ships = useMemo(() => fleet ?? [ship], [fleet, ship]);
  // The course: where the Fly map's pick would send the ship. Drawn state only; nothing is sent before "Fly there". It ends when the ship is under way.
  const [pickedDestination, setDestination] = useState<string | null>(null);
  if (ship.nav.status === "IN_TRANSIT" && pickedDestination !== null) setDestination(null);
  const destination = ship.nav.status === "IN_TRANSIT" ? null : pickedDestination;
  const facts = useShipFacts(ship, ships, destination);
  // The route's tool opens it (even a dim one); later clicks stay local, and a ship that departs keeps its tool open.
  const [tool, setTool] = useState<ShipTool>(openOn ?? "fly");
  const { Middle } = toolOf(tool);
  const course = { destination, setDestination, openTool: setTool };
  // Built once: the Work card and the Work row read the same jobs and cannot disagree.
  const work = useWork(facts, actions, course);

  return (
    <>
      <Strip ship={ship} ships={ships} />
      <div className="lcars-ship__columns">
        <div className="lcars-ship__middle">
          <Middle facts={facts} actions={actions} course={course} work={work} />
        </div>
        <ShipRight facts={facts} actions={actions} work={work} tool={tool} onTool={setTool} />
      </div>
    </>
  );
}
