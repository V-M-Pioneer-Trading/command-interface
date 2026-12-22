import { useEffect, useState } from "react";
import type { Waypoint } from "../../../api/navigationService";
import type { ShipActions } from "../../../hooks/useShipActions";
import { useWorkResults, type WorkResults } from "../../../hooks/workResults";
import { firstUnmet, type Condition, type FixId } from "../conditions";
import { HAND_COOLING_REASON, handConditions, handDrawn, mineConditions, type HandKind } from "../handActions";
import { helmRows } from "../helmRows";
import { hasFaction, negotiateConditions } from "../negotiate";
import { useNegotiateInput } from "../useNegotiateInput";
import type { ShipFacts } from "./facts";
import type { Course } from "./types";

export type JobId = "mine" | "survey" | "siphon" | "refine" | "scan" | "chart" | "negotiate";

/** One job of the Work tool: its conditions in the gate's order, and the gate's verdict. */
export interface Job {
  id: JobId;
  label: string;
  /** The job as a verb phrase, for the row's subtitle ("negotiate a contract"). */
  phrase: string;
  /** One sentence of what it does. */
  blurb: string;
  conditions: Condition[];
  /** The first unmet condition's reason (the button's title), or undefined when the job is ready. */
  reason: string | undefined;
  state: "ready" | "cooling" | "unmet";
}

/** The button next to an unmet condition: what it says and what it does (it sends nothing but the orbit). */
export interface Fix {
  label: string;
  run: () => void;
  /** Why the button cannot be pressed now (the hand lock, scope, an action running). */
  disabled?: string | undefined;
}

export interface Work {
  /** Always the seven jobs, in this order. */
  jobs: Job[];
  /** The jobs that are ready here. */
  possible: Job[];
  /** The button for a condition's fix, or undefined when there is none to offer (under way, no such place known). */
  fixFor: (fix: FixId) => Fix | undefined;
  /** The nearest place with a faction, which "Set course" draws; null when none is known. */
  nearestFaction: string | null;
  results: WorkResults;
}

const isFuture = (expiration: string | null | undefined): boolean => !!expiration && new Date(expiration).getTime() > Date.now();
/** The longest delay a timer takes: a larger one fires at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** Whether the cooldown is running. One timer to its end, so the screen re-renders once and not every second (`JobStatus` counts the seconds itself). */
function useCooling(expiration: string | null | undefined): boolean {
  const [cooling, setCooling] = useState(() => isFuture(expiration));
  const [countedFor, setCountedFor] = useState(expiration);
  const [tick, setTick] = useState(0);
  if (expiration !== countedFor) {
    setCountedFor(expiration);
    setCooling(isFuture(expiration));
  }
  useEffect(() => {
    if (!cooling || !expiration) return undefined;
    const timer = setTimeout(() => {
      // A timer that fires early (the clock set back, the MAX_TIMER_MS cap) re-arms: `tick` changes the effect's inputs.
      if (isFuture(expiration)) setTick((t) => t + 1);
      else setCooling(false);
    }, Math.min(MAX_TIMER_MS, Math.max(0, new Date(expiration).getTime() - Date.now()) + 1));
    return () => { clearTimeout(timer); };
  }, [cooling, expiration, tick]);
  return cooling;
}

/** A part the job needs, added in front of the gate's own conditions (after the lock): the gate does not check it, the game does. */
function needing(conditions: Condition[], blocked: string | null, part: { reason: string; label: string; fitted: boolean }): Condition[] {
  const lead = blocked === null ? 0 : 1;
  return [...conditions.slice(0, lead), { reason: part.reason, label: part.label, met: part.fitted, fix: "parts" }, ...conditions.slice(lead)];
}

/** The nearest waypoint with a faction other than the ship's own, by the Fly list's distance (ties: natural symbol order). */
function nearestFactionOf(facts: ShipFacts): string | null {
  const data = facts.waypointData?.data;
  if (data === undefined) return null;
  const withFaction = new Set(data.filter((w: Waypoint) => hasFaction(w)).map((w) => w.symbol));
  const rows = helmRows(data, facts.ship.nav.waypointSymbol, true).filter((r) => withFaction.has(r.symbol) && !r.here && r.distance !== null);
  rows.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  return rows[0]?.symbol ?? null;
}

const SCAN: HandKind = "scanSystems";

/**
 * The Work tool's model, built ONCE by `ShipScreen` and read by the card and by the row, so they cannot disagree. Every
 * job's conditions are the code's own gates (`handConditions`, `mineConditions`, `negotiateConditions`: the gate is their
 * first unmet condition); a missing part is one more condition in front, never a hidden job. It reads nothing the screen
 * does not already read.
 */
export function useWork(facts: ShipFacts, actions: ShipActions, course: Course): Work {
  const { ship, here } = facts;
  const { blocked, act } = actions;
  const cooling = useCooling(ship.cooldown.expiration);
  const negotiate = useNegotiateInput(ship, blocked);
  const results = useWorkResults(ship.symbol);
  const hand = (kind: HandKind) => handConditions(kind, { blocked, ship, cooling, here });
  const part = (kind: HandKind, reason: string, label: string) => ({ reason, label, fitted: handDrawn(kind, ship) });

  const make = (id: JobId, label: string, phrase: string, blurb: string, conditions: Condition[]): Job => {
    const reason = firstUnmet(conditions);
    return { id, label, phrase, blurb, conditions, reason, state: reason === undefined ? "ready" : reason === HAND_COOLING_REASON ? "cooling" : "unmet" };
  };
  const jobs: Job[] = [
    make("mine", "Mine", "mine", "Extract ore from the asteroid or ice the ship orbits; a survey held here aims it.", mineConditions("extract", { blocked, ship, cooling })),
    make("survey", "Survey", "survey", "Scan the deposits here and keep what is found, to aim a later extract.", mineConditions("survey", { blocked, ship, cooling })),
    make("siphon", "Siphon", "siphon", "Draw gas from a gas giant.", needing(hand("siphon"), blocked, part("siphon", "Needs a gas siphon", "Gas siphon fitted"))),
    make("refine", "Refine", "refine", "Turn raw cargo into a product.", needing(hand("refine"), blocked, part("refine", "Needs a refinery", "Refinery fitted"))),
    make("scan", "Scan", "scan", "Look for systems, waypoints or ships near the ship.", needing(hand(SCAN), blocked, part(SCAN, "Needs a sensor array", "Sensor array fitted"))),
    make("chart", "Chart", "chart", "Chart this waypoint for the reward.", hand("chart")),
    make("negotiate", "Negotiate", "negotiate a contract", "Ask the faction here for a contract.", negotiateConditions(negotiate)),
  ];

  const nearestFaction = nearestFactionOf(facts);
  const fixFor = (fix: FixId): Fix | undefined => {
    switch (fix) {
      case "orbit":
        return { label: "Go to orbit", run: () => { act({ kind: "orbit" }); }, disabled: blocked ?? undefined };
      case "parts":
        return { label: "Open Parts", run: () => { course.openTool("parts"); } };
      case "course":
        return nearestFaction === null
          ? undefined
          : { label: "Set course", run: () => { course.setDestination(nearestFaction); course.openTool("fly"); } };
    }
  };
  return { jobs, possible: jobs.filter((j) => j.state === "ready"), fixFor, nearestFaction, results };
}
