import { formatTime } from "../components/autopilot/timeLabels";

/**
 * The one rule for an earnings number (meta#477). `null`: unknown, a screen shows a dash. A value nobody answered is
 * unknown; so is a 0 from a window the ledger does not cover, because nothing says nothing happened.
 */
export function knownMoney(value: number | undefined, covered: boolean): number | null {
  if (value === undefined || (!covered && value === 0)) return null;
  return value;
}

/** The note a screen shows while its window is not fully covered; `countsSince` is `null` while the ledger is empty. */
export function countingSince(countsSince: string | null): string {
  return countsSince === null ? "nothing counted yet" : `counting since ${formatTime(countsSince)}`;
}
