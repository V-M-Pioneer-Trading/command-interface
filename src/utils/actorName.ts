/**
 * Who did something, from the account id a service stored: never the raw id. "You" is the session's own user only;
 * `null` when the id is missing or of a kind that is not known.
 */
export function actorName(actor: string | null | undefined, userId: string | undefined): "You" | "Operator" | "Supervisor" | null {
  if (!actor) return null;
  if (actor === userId) return "You";
  if (actor.startsWith("user_")) return "Operator";
  return actor.startsWith("mch_") ? "Supervisor" : null;
}
