export function systemSymbolFromWaypoint(waypointSymbol: string | null | undefined): string | null {
  if (!waypointSymbol) return null;
  return waypointSymbol.split("-").slice(0, 2).join("-");
}

/** A waypoint's symbol without its system's prefix: `X1-PZ26-A1` → `A1`. */
export function shortSymbol(symbol: string, systemSymbol: string): string {
  const prefix = `${systemSymbol}-`;
  return symbol.startsWith(prefix) ? symbol.slice(prefix.length) : symbol;
}

export function formatCountdown(seconds: number): string {
  if (seconds <= 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m)}:${String(s).padStart(2, "0")}`;
}
