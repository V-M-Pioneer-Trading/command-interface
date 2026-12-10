/** The first character of a string, whole even when it is outside the BMP; "" for an empty one. */
function first(text: string): string {
  const point = text.codePointAt(0);
  return point === undefined ? "" : String.fromCodePoint(point);
}

/** The operator block's letters: first letters of up to two words of the full name, else the email's first letter, else "OP". */
export function initials(fullName: string | null | undefined, email: string | null | undefined): string {
  const fromName = (fullName ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(first)
    .join("");
  if (fromName) return fromName.toUpperCase();
  const fromEmail = first((email ?? "").trim());
  return fromEmail ? fromEmail.toUpperCase() : "OP";
}
