import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOperator } from "../../context/OperatorContext";
import { useAgentQuery, useKnownSystemsQuery, useShipsQuery, useShipSystemWaypointReads } from "../../hooks/queries";
import { queryKeys } from "../../hooks/queryKeys";
import { replaceRoute, useHash, type Route } from "../../routing/route";
import { systemSymbolFromWaypoint } from "../../utils/spaceTraders";
import { mapSystem } from "./mapSystem";
import { claimRegistration, isStartDecided, markStartDecided } from "./startDecision";

/** A read that is no longer waiting for an answer: answered, failed, or never asked (signed out). */
const settled = (query: { status: string; fetchStatus: string }): boolean => query.status !== "pending" || query.fetchStatus === "idle";

const OVERVIEW: Route = { kind: "section", section: "overview" };
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Which level the Overview map shows. The one map, at two levels. A system's map (`#/system/<symbol>`, `system` is the symbol) or the galaxy (`#/overview`
 * with `system` null) over the same strip and right panel; `SectionCell` renders this same element for both.
 *
 * The hash is the truth, after the first decision of the page load (`startDecision.ts`). Before it, `#/overview` runs
 * the start rule (`mapSystem`: the known system with the most ships, ties by symbol, none: the first known one, none
 * known: the galaxy level) and REPLACES the hash with `#/system/<symbol>` (an effect, never while rendering), showing the
 * decided system meanwhile so the galaxy never flashes; a `#/system/<symbol>` that is known opens and counts as the
 * decision, one that is not known (unlisted, or not charted with no answered read) runs the start rule and rewrites the
 * hash. A hash that is not exactly `#/overview` but reaches Overview (an unknown one, which `route.ts` never rewrites)
 * shows the start system and leaves the hash. After the decision `#/overview` is the galaxy (also the menu item from
 * another section and the browser's Back), a system's symbol is that system.
 *
 * KNOWN = charted on the systems list, or its own waypoint read answered (a ship in it triggers that read, once per page
 * load: it is what registers a newly reached system; the list is then asked again once for it). The decision waits for
 * Clerk (`isLoaded`: a signed-out look before it would write the wrong system into the URL), the ships, the systems list
 * and the reads of the ships' systems the list does not hold as charted; not for the agent, which is read only for the
 * home ring. With the list failing (no data at all) every ship system counts as known and `#/system/<symbol>` opens as
 * it always did. Nothing here is read for a system with no ship of ours, and no click, row, zoom or pan reads anything.
 */
export function useOverviewLevel(system: string | null) {
  const { isLoaded } = useOperator();
  const queryClient = useQueryClient();
  const hash = useHash();
  const onOverviewHash = hash === "#/overview";

  const shipsQuery = useShipsQuery();
  const fleet = shipsQuery.data;
  const agent = useAgentQuery();
  const home = systemSymbolFromWaypoint(agent.data?.headquarters);
  const systemsQuery = useKnownSystemsQuery();
  const list = systemsQuery.data?.data;
  const listFailed = systemsQuery.isError && list === undefined;

  // The systems the operator's ships are in, one read each (once per page load), and what they answered.
  const shipSystems = useMemo(() => [...new Set((fleet ?? []).map((s) => s.nav.systemSymbol))].sort(byCode), [fleet]);
  const reads = useShipSystemWaypointReads(shipSystems);
  const charted = useMemo(() => new Set((list ?? []).filter((s) => s.charted).map((s) => s.symbol)), [list]);
  const answeredKey = shipSystems.filter((_, i) => reads[i]?.status === "success").join("|");
  const answered = useMemo(() => new Set(answeredKey === "" ? [] : answeredKey.split("|")), [answeredKey]);
  const known = useMemo(() => new Set([...charted, ...answered, ...(listFailed ? shipSystems : [])]), [charted, answered, listFailed, shipSystems]);

  // A system a ship's own read charted that the list did not hold: the list is asked once more for it, never in a loop.
  useEffect(() => {
    if (list === undefined) return;
    for (const symbol of answered) {
      if (!charted.has(symbol) && claimRegistration(symbol)) void queryClient.invalidateQueries({ queryKey: queryKeys.knownSystems() });
    }
  }, [list, charted, answered, queryClient]);

  const shipsSettled = isLoaded && settled(shipsQuery);
  const readsSettled = shipSystems.every((symbol, i) => charted.has(symbol) || reads[i]?.status !== "pending");
  const ready = shipsSettled && systemsQuery.status !== "pending" && readsSettled;
  const startSystem = ready ? mapSystem(fleet, known, listFailed ? home : null) : undefined;

  /** Whether a route's system may be opened: known, still waiting for an answer, or not (no map, no read). */
  const knownOf = (symbol: string): "yes" | "wait" | "no" => {
    if (listFailed) return "yes";
    if (systemsQuery.status === "pending") return "wait";
    if (charted.has(symbol)) return "yes";
    if (!shipsSettled) return "wait";
    const at = shipSystems.indexOf(symbol);
    if (at === -1) return "no";
    const status = reads[at]?.status;
    return status === "pending" ? "wait" : status === "success" ? "yes" : "no";
  };
  const verdict = system === null ? null : knownOf(system);

  // What is shown: undefined = still deciding (Loading…), null = the galaxy, a symbol = that system's map. `held` is the
  // start system decided on a bare `#/overview`, kept until the hash it was written to catches up.
  const [held, setHeld] = useState<string | null | undefined>(undefined);
  let shown: string | null | undefined;
  if (system !== null) {
    if (held !== undefined) setHeld(undefined);
    shown = verdict === "yes" ? system : verdict === "wait" ? undefined : startSystem;
  } else if (onOverviewHash) {
    if (held !== undefined) shown = held;
    else if (isStartDecided()) shown = null;
    else {
      shown = startSystem;
      if (startSystem !== undefined) setHeld(startSystem);
    }
  } else {
    shown = startSystem;
  }

  useEffect(() => {
    if (shown === undefined) return;
    if (system !== null) {
      if (verdict === "yes") markStartDecided();
      else if (verdict === "no") {
        markStartDecided();
        replaceRoute(shown === null ? OVERVIEW : { kind: "system", symbol: shown });
      }
    } else if (!isStartDecided()) {
      markStartDecided();
      if (onOverviewHash && shown !== null) replaceRoute({ kind: "system", symbol: shown });
    }
  }, [shown, system, verdict, onOverviewHash]);

  return { shown, known, shipSystems, home, systemsQuery, shipsQuery, fleet, list };
}
