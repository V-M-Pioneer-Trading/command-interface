/** Open problems = distinct `dedupeKey` among the digest's anomalies (the digest has no open/closed flag). */
export function openProblemCount(anomalies: readonly { dedupeKey: string }[]): number {
  return new Set(anomalies.map((a) => a.dedupeKey)).size;
}
