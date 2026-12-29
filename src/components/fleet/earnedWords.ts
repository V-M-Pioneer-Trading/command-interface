import { formatNumber } from "../../utils/formatNumber";

/** The known limit of a ship's earnings, said on the column and the card line. */
export const EARNED_LIMIT = "Contract payments belong to no ship, so a ship on contract work reads low or negative: it buys and burns fuel.";

/** A ship's net over the window; `null` and `undefined` are unknown, never 0. */
export const earnedWords = (value: number | null | undefined) => (value === null || value === undefined ? "—" : formatNumber(value));
