import { formatNumber } from "../../utils/formatNumber";

/** The known limit of a ship's earnings, said on the column and the card line. */
export const EARNED_LIMIT = "A contract's final payment counts for the ship of the last delivery; the payment on accepting belongs to no ship. Other ships that buy and deliver for it get no share, so they can read low or negative.";

/** A ship's net over the window; `null` and `undefined` are unknown, never 0. */
export const earnedWords = (value: number | null | undefined) => (value === null || value === undefined ? "—" : formatNumber(value));
