/**
 * Whether the Overview's start decision has been made on this page load, and which systems already told the systems
 * list about themselves. Module values, held while the page is open and never in storage (like `panelHidden.ts`), so
 * they outlive the section: Overview → Fleet → Overview does not decide again, and the hash is the truth after the
 * first decision (`#/overview` is the galaxy, `#/system/<symbol>` a system). A reload starts from nothing.
 */
let decided = false;
const registered = new Set<string>();
let lastSystem: string | null = null;

/** The system whose map was shown last: its name is the white one on the galaxy level. */
export const lastShownSystem = (): string | null => lastSystem;

export function markShownSystem(symbol: string): void {
  lastSystem = symbol;
}

export const isStartDecided = (): boolean => decided;

export function markStartDecided(): void {
  decided = true;
}

/** True the first time for a system, false after: the list is re-read once per system the ships' waypoint read charted, never in a loop. */
export function claimRegistration(system: string): boolean {
  if (registered.has(system)) return false;
  registered.add(system);
  return true;
}

/** For tests: the page "reloads". */
export function resetStartDecision(): void {
  decided = false;
  registered.clear();
  lastSystem = null;
}
