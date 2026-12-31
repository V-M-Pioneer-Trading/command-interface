import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import {
  useAgentQuery, useKnownSystemsQuery, useOpportunitiesQuery, useShipsQuery, useShipTasksOnce, useSystemMarketsQuery,
} from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import { replaceRoute, useRoute } from "../../routing/route";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { BandMenu } from "../common/BandMenu";
import { JoinedButtons } from "../common/JoinedButtons";
import { QueryState } from "../common/QueryState";
import { mapSystem } from "../overview/mapSystem";
import { Opportunities } from "./Opportunities";
import { Prices } from "./Prices";
import { freshMarkets, nothingWords } from "./tradingView";
import "../fleet/FleetSection.css";
import "../fleet/RoutesSection.css";
import "./TradingSection.css";

const VIEWS = ["opportunities", "prices"] as const;
type View = (typeof VIEWS)[number];

/** A failed read shows nothing old, except on 503 ("ask later"), which keeps the last answer. */
const answered = <T,>(query: { status: string; error: unknown; data: T | undefined }): T | undefined =>
  query.status === "success" || (query.error instanceof ApiError && query.error.status === 503) ? query.data : undefined;

/** `#/trading` (meta#489): where to buy and sell, from market-service's stored reads. Nothing is bought or started here. */
export function TradingSection() {
  const systems = useKnownSystemsQuery();
  const ships = useShipsQuery();
  const agent = useAgentQuery();
  // A link to one good's prices (meta#523): taken on opening, then dropped from the hash.
  const route = useRoute();
  const [linked] = useState(route.kind === "section" ? route.good : undefined);
  useEffect(() => {
    if (linked !== undefined) replaceRoute({ kind: "section", section: "trading" });
  }, [linked]);
  const [chosen, setChosen] = useState<string | null>(linked?.system ?? null);

  // Overview's start rule, over the charted systems and the ships' own.
  const list = systems.data?.data ?? [];
  const known = new Set([...list.filter((s) => s.charted).map((s) => s.symbol), ...(ships.data ?? []).map((s) => s.nav.systemSymbol)]);
  const home = systemSymbolFromWaypoint(agent.data?.headquarters);
  const settled = systems.status !== "pending" && ships.status !== "pending";
  const start = settled ? mapSystem(ships.data, known, home) : null;
  // Held once decided: a ship that leaves the system does not move the screen.
  if (chosen === null && start !== null) setChosen(start);

  if (chosen === null)
    return (
      <div className="lcars-fleet lcars-trading">
        <p className="lcars-fleet__empty">{settled ? (systems.error?.message ?? "No system known yet") : "Loading…"}</p>
      </div>
    );
  const options = [...new Set([...known, chosen])].sort();
  // Not keyed by the system: a remount would take the strip, and the focus on its system menu, with it.
  const good = linked?.system === chosen ? linked.symbol : null;
  return <TradingSystem system={chosen} systems={options} onSystem={setChosen} openGood={good} />;
}

function TradingSystem({ system, systems, onSystem, openGood }: { system: string; systems: string[]; onSystem: (system: string) => void; openGood: string | null }) {
  // Held above both views, so the switch keeps each one's pick.
  const [view, setView] = useState<View>(openGood === null ? "opportunities" : "prices");
  const [row, setRow] = useState<string | null>(null);
  const [good, setGood] = useState<string | null>(openGood);
  const [market, setMarket] = useState<string | null>(null);
  const opportunities = useOpportunitiesQuery(system);
  const markets = useSystemMarketsQuery(system);
  const tasks = useShipTasksOnce();
  const now = useNow();
  const stored = answered(markets)?.markets;
  const found = answered(opportunities);

  return (
    <div className="lcars-fleet lcars-trading">
      <div className="lcars-fleet__head lcars-routes__head" data-testid="trading-strip">
        <h2 className="lcars-fleet__title lcars-trading__name">Trading</h2>
        <span className="lcars-routes__facts">
          {system} · {stored?.length ?? "—"} {stored?.length === 1 ? "market" : "markets"} stored ·{" "}
          <b>{stored ? freshMarkets(stored, now) : "—"}</b> read in the last 30 min
        </span>
        <div className="lcars-trading__views">
          <JoinedButtons
            label="View"
            options={VIEWS}
            value={view}
            labelOf={(v) => (v === "opportunities" ? "Opportunities" : "Prices")}
            onChange={setView}
          />
        </div>
        <BandMenu className="lcars-trading__systems" triggerClassName="lcars-fleet__systems-trigger" ariaLabel={`System: ${system}`} trigger={`${system} ▾`}>
          {(close) => (
            <JoinedButtons
              label="System"
              accent="lavender"
              options={systems}
              value={system}
              loose
              onChange={(next) => {
                close();
                setRow(null);
                setGood(null);
                setMarket(null);
                onSystem(next);
              }}
            />
          )}
        </BandMenu>
      </div>
      {view === "prices" ? (
        stored === undefined ? (
          <QueryState query={markets}>{() => null}</QueryState>
        ) : stored.length === 0 ? (
          <Nothing head="Not stored yet" text={`No market of ${system} is stored, so there are no prices to show.`} />
        ) : (
          <Prices
            system={system}
            markets={stored}
            now={now}
            good={good}
            market={market}
            onGood={(next) => { setGood(next); setMarket(null); }}
            onMarket={setMarket}
          />
        )
      ) : found === undefined ? (
        <QueryState query={opportunities}>{() => null}</QueryState>
      ) : found.opportunities.length > 0 ? (
        <Opportunities
          system={system}
          read={found}
          tasks={tasks}
          now={now}
          picked={row}
          onPick={setRow}
          onPrices={(next) => { setGood(next); setMarket(null); setView("prices"); }}
        />
      ) : stored === undefined ? (
        // Which kind of nothing it is comes from the stored markets.
        <QueryState query={markets}>{() => null}</QueryState>
      ) : (
        <Nothing {...nothingWords(system, stored)} />
      )}
    </div>
  );
}

function Nothing({ head, text }: { head: string; text: string }) {
  return (
    <div className="lcars-trading__nothing">
      <h3>{head}</h3>
      <p>{text}</p>
    </div>
  );
}
