const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

/** The time left to `iso`: days and hours, on the last day hours and minutes. "—" for no time and for one that has passed. */
export function resetIn(iso: string | null, now: number): string {
  // A started minute counts, so the last seconds never read as zero.
  const minutes = iso === null ? NaN : Math.ceil((Date.parse(iso) - now) / MINUTE_MS);
  if (!(minutes > 0)) return "—";
  const hours = Math.floor(minutes / 60);
  return minutes < DAY_MINUTES
    ? `${String(hours)} h ${String(minutes % 60)} min`
    : `${String(Math.floor(hours / 24))} d ${String(hours % 24)} h`;
}
