import { useMemo } from "react";
import type { Waypoint } from "../api/navigationService";
import { markWords, type SiteRead } from "../utils/construction";
import { useStoredConstructionQueries } from "./queries";

export interface ConstructionView {
  /** The waypoints as to draw: one whose stored site is complete is no longer under construction, whatever its row says. */
  waypoints: readonly Waypoint[];
  /** Per waypoint still under construction: what is known of its site. */
  sites: ReadonlyMap<string, SiteRead>;
  /** Per waypoint still under construction: the words of its mark. */
  marks: ReadonlyMap<string, string>;
}

/**
 * The construction sites among `waypoints`, the ones a screen shows: only a waypoint under construction is read (few per
 * system). A failed read gives no numbers ("failed"); "complete" holds from the last answer, a site never goes back.
 */
export function useConstructionSites(waypoints: readonly Waypoint[]): ConstructionView {
  const building = waypoints.filter((w) => w.isUnderConstruction).map((w) => w.symbol);
  const reads = useStoredConstructionQueries(building);
  const found = building.map((symbol, i): [string, SiteRead | null] => {
    const q = reads[i];
    const site = q?.data?.site;
    if (site?.isComplete === true) return [symbol, null];
    if (q?.isError === true) return [symbol, { state: "failed" }];
    if (q?.data === undefined) return [symbol, { state: "loading" }];
    return [symbol, site ? { state: "stored", site } : { state: "unstored" }];
  });
  // One key over what was found: the map lays out again only when the waypoints or the answers change.
  const key = JSON.stringify(found);
  return useMemo(() => {
    const entries = JSON.parse(key) as [string, SiteRead | null][];
    const finished = new Set(entries.filter(([, read]) => read === null).map(([symbol]) => symbol));
    const sites = new Map(entries.flatMap(([symbol, read]): [string, SiteRead][] => (read === null ? [] : [[symbol, read]])));
    return {
      waypoints: finished.size === 0 ? waypoints : waypoints.map((w) => (finished.has(w.symbol) ? { ...w, isUnderConstruction: false } : w)),
      sites,
      marks: new Map([...sites].map(([symbol, read]) => [symbol, markWords(read)])),
    };
  }, [key, waypoints]);
}
