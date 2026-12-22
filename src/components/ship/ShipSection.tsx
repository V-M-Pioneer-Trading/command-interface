import { NotStoredError } from "../../api/client";
import { useOperator } from "../../context/OperatorContext";
import { useShipsQuery } from "../../hooks/queries";
import { sectionHref, type ShipTool } from "../../routing/route";
import { nonEmpty } from "../../utils/nonEmpty";
import { ShipScreen } from "./ShipScreen";
import "./ShipSection.css";

/**
 * `#/ship/<symbol>[/<tool>]`: one ship on a full screen (`tool` is the tool it opens on, read once on mount). This part only decides which of the no-data answers to give; a
 * found ship goes to `ShipScreen`, which owns every per-ship hook, so nothing per-ship runs for an unknown symbol.
 */
export function ShipSection({ symbol, tool }: { symbol: string; tool?: ShipTool | undefined }) {
  const { isLoaded } = useOperator();
  const query = useShipsQuery();

  if (!isLoaded) return <p className="lcars-ship__note">Loading…</p>;
  const ships = query.data;
  if (ships === undefined) {
    return query.isError ? (
      <p className={query.error instanceof NotStoredError ? "lcars-ship__note" : "lcars-ship__note lcars-ship__note--error"}>
        {nonEmpty(query.error.message) ?? "Request failed"}
      </p>
    ) : (
      <p className="lcars-ship__note">Loading…</p>
    );
  }
  const ship = ships.find((s) => s.symbol === symbol);
  if (!ship) {
    return (
      <div className="lcars-ship__note">
        <p>No such ship {symbol}</p>
        <a className="lcars-ship__link" href={sectionHref("fleet")}>Back to the fleet</a>
      </div>
    );
  }
  return (
    <div className="lcars-ship">
      {/* A failed poll that still has data keeps the screen: replacing it would drop an open confirmation mid-purchase. */}
      {query.isError && (
        <p className="lcars-ship__note lcars-ship__note--error">{nonEmpty(query.error.message) ?? "Request failed"}</p>
      )}
      <ShipScreen key={symbol} ship={ship} tool={tool} />
    </div>
  );
}
