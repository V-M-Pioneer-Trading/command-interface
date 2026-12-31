import { useState } from "react";
import { GoodName } from "../common/GoodName";
import type { Waypoint } from "../../api/navigationService";
import { SCOPE_UNIVERSE_REFRESH, gateReason, useOperator } from "../../context/OperatorContext";
import { useStoredMarketsQuery } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import { useReadSite } from "../../hooks/useReadSite";
import { readAge, type SiteRead } from "../../utils/construction";
import { formatNumber } from "../../utils/formatNumber";
import { PillButton } from "../common/PillButton";
import { tradingHref } from "../../routing/route";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { MadeFrom } from "../supply/MadeFrom";
import { elsewhereWords, goodsOf } from "../overview/placeTool";

/**
 * The "Construction" block of a picked waypoint under construction (meta#521): each material with a bar, "n of m" and
 * when the stored numbers were read; without a stored site, no numbers. "Read site" / "Read again" is the only press
 * here that reaches the game. A picked material names the system's markets that sell it, from stored prices (the read of
 * the Cargo tool's "Elsewhere" line), sent only once a material is picked.
 */
export function ConstructionBlock({
  waypoint,
  waypoints,
  read,
  onOpenTab,
}: {
  waypoint: string;
  waypoints: readonly Waypoint[];
  read: SiteRead;
  /** Opens the system's Construction tab (meta#590); absent where the project read names no project here. */
  onOpenTab?: (() => void) | undefined;
}) {
  const operator = useOperator();
  const now = useNow();
  const site = useReadSite(waypoint);
  const [picked, setPicked] = useState<string | null>(null);
  const system = systemSymbolFromWaypoint(waypoint) ?? "";
  const reason = gateReason(operator, SCOPE_UNIVERSE_REFRESH);

  const markets = waypoints.filter((w) => w.traits.some((t) => t.symbol === "MARKETPLACE")).map((w) => w.symbol);
  const stored = useStoredMarketsQuery(markets, { enabled: picked !== null });
  const sellers = markets.flatMap((symbol, i) => {
    const market = stored[i]?.data;
    return market === undefined ? [] : elsewhereWords(symbol, goodsOf(market).find((g) => g.symbol === picked));
  });
  const lookingUp = stored.some((s) => s.isLoading);

  const button = (label: string) => (
    <PillButton accent="blue" disabled={reason !== undefined || site.running} title={reason} onClick={site.press}>
      {site.running ? "Reading…" : label}
    </PillButton>
  );

  return (
    <section aria-label="Construction" className="lcars-construction">
      <h3 className="lcars-system__sub">Construction</h3>
      {onOpenTab && (
        <PillButton accent="blue" onClick={onOpenTab}>
          Construction tab ›
        </PillButton>
      )}
      {read.state === "loading" && <p className="lcars-system__line">Loading…</p>}
      {read.state === "failed" && <p className="lcars-system__line">— The stored site could not be read</p>}
      {read.state === "unstored" && (
        <>
          <p className="lcars-system__line">Not read yet</p>
          {button("Read site")}
        </>
      )}
      {read.state === "stored" && (
        <>
          <ul className="lcars-system__plain">
            {read.site.materials.map((m) => (
              <li key={m.tradeSymbol}>
                <button
                  type="button"
                  className="lcars-construction__material"
                  aria-pressed={picked === m.tradeSymbol}
                  onClick={() => { setPicked(m.tradeSymbol); }}
                >
                  <span>
                    <GoodName symbol={m.tradeSymbol} size={24} />
                  </span>
                  <span>
                    {formatNumber(m.fulfilled)} of {formatNumber(m.required)}
                  </span>
                  <span className="lcars-system__gauge-track" aria-hidden="true">
                    <span className="lcars-system__gauge-fill" style={{ width: `${String(m.required > 0 ? Math.min(100, (m.fulfilled / m.required) * 100) : 0)}%` }} />
                  </span>
                </button>
                {picked === m.tradeSymbol && (
                  <>
                    <p className="lcars-system__line">
                      {sellers.length > 0 ? sellers.join(" · ") : lookingUp ? "Looking up stored prices…" : "No market with a stored price sells this"}
                    </p>
                    <span className="lcars-supply__label">Made from</span>
                    <MadeFrom
                      system={system}
                      good={m.tradeSymbol}
                      pick={(good) => (
                        <a className="lcars-supply__good" href={tradingHref(system, good)}>
                          <GoodName symbol={good} size={24} />
                        </a>
                      )}
                    />
                  </>
                )}
              </li>
            ))}
          </ul>
          <p className="lcars-construction__read">
            <span className="lcars-system__line">{readAge(read.site.readAt, now)}</span>
            {button("Read again")}
          </p>
        </>
      )}
      {site.error !== null && (
        <p className="lcars-query-state lcars-query-state--error" role="alert">
          {site.error}
        </p>
      )}
    </section>
  );
}
