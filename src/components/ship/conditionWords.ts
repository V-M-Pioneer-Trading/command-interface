/** A part's condition as a whole percent, or "unknown" when the ship carries none (never NaN). */
export const conditionWords = (condition: number | null | undefined): string =>
  typeof condition === "number" && Number.isFinite(condition) ? `${String(Math.round(condition * 100))}%` : "unknown";
