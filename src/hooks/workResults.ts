import { useQuery } from "@tanstack/react-query";
import type { ActionResult, ShipAction } from "./useShipActions";
import { queryKeys } from "./queryKeys";

/** The last answer of each job of one ship, as one sentence, by result key (`resultKey`). In memory only: gone on reload. */
export type WorkResults = Partial<Record<string, string>>;

/** How many symbols a sentence names before it says "and more". */
export const ALERT_SYMBOLS = 8;
export const listed = (symbols: readonly string[]): string =>
  symbols.length === 0 ? "nothing" : symbols.slice(0, ALERT_SYMBOLS).join(", ") + (symbols.length > ALERT_SYMBOLS ? ` and ${String(symbols.length - ALERT_SYMBOLS)} more` : "");

/** An extract with a survey is still a Mine run: it shares the result of Extract. */
export const resultKey = (kind: ShipAction["kind"]): string => (kind === "extractWithSurvey" ? "extract" : kind);

/** The sentence a finished job leaves in the Work card, from the answer the action already returned; undefined for an action that is no job. */
export function resultText(action: ShipAction, result: ActionResult): string | undefined {
  switch (action.kind) {
    case "extract":
    case "extractWithSurvey":
      return `Extracted ${result.yielded ?? "nothing"}`;
    case "siphon":
      return `Siphoned ${result.yielded ?? "nothing"}`;
    case "survey": {
      const surveys = result.surveys ?? [];
      const deposits = [...new Set(surveys.flatMap((s) => s.deposits.map((d) => d.symbol)))];
      return `Survey found ${String(surveys.length)} spot${surveys.length === 1 ? "" : "s"}: ${listed(deposits)}`;
    }
    case "refine":
      return `Refined ${result.produced ?? "nothing"}`;
    case "scanSystems":
    case "scanWaypoints":
    case "scanShips": {
      const found = result.found ?? [];
      const what = action.kind === "scanSystems" ? "system" : action.kind === "scanWaypoints" ? "waypoint" : "ship";
      return `Found ${String(found.length)} ${what}${found.length === 1 ? "" : "s"}: ${listed(found)}`;
    }
    case "chart": {
      const reward = result.chartReward === undefined ? "" : ` · reward ${result.chartReward.toLocaleString()} credits`;
      return `Charted ${result.chartedWaypoint ?? "the waypoint"}${reward}`;
    }
    case "negotiate": {
      const c = result.contract;
      return c === undefined ? "A new contract was offered" : `New offer ${c.id.slice(0, 8)} · ${c.type} · ${c.factionSymbol}`;
    }
    default:
      return undefined;
  }
}

/** One ship's last results; written by `useShipActions` (never fetched), like the surveys. */
export function useWorkResults(symbol: string | null): WorkResults {
  const { data } = useQuery<WorkResults>({
    queryKey: queryKeys.workResults(symbol),
    queryFn: () => ({}),
    initialData: {},
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data;
}
