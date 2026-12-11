/** A ship's nav status in words. One table for the map's `aria-label`s and the System section's panels and rows. */
const WORD: Record<string, string> = { DOCKED: "docked", IN_ORBIT: "in orbit", IN_TRANSIT: "in transit" };
/** "Under way": a ship in transit, as a stand-alone word. */
export const UNDER_WAY = "Under way";
const WHERE: Record<string, string> = { DOCKED: "Docked at", IN_ORBIT: "In orbit of", IN_TRANSIT: `${UNDER_WAY} to` };

/** "docked", "in orbit", "in transit". A status this table lacks reads as its own words, lower case. */
export function statusWord(status: string): string {
  return WORD[status] ?? status.replaceAll("_", " ").toLowerCase();
}

/** The lead of "where it is": "Docked at", "In orbit of", "Under way to". */
export function statusWhere(status: string): string {
  return WHERE[status] ?? statusWord(status);
}
