import { nonEmpty } from "../utils/nonEmpty";
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_TEXT_MESSAGE = 500;

/**
 * The backends disagree about error-body shape: agent/fleet return a flat
 * `{ error }` or `{ message }`, automation-service nests it as
 * `{ error: { message } }`, navigation-service sends Spring ProblemDetail
 * `{ type, title, status, detail }` (`detail` is read, `title` is not), a few
 * answer plain text, or there is no body at all. Both are handled here so every client in this
 * directory raises the same `ApiError` — previously automation-service had to
 * carry a second copy of this function for the nested case alone.
 *
 * Takes the already-parsed body (openapi-fetch has consumed it). Anything
 * else (a null or empty body, an array, a blank text) gives `statusText`. A plain-text
 * body is the message, trimmed and cut at `MAX_TEXT_MESSAGE` so an HTML error
 * page cannot flood an alert. Order: `error`, `message`, `detail`, text body.
 */
export function errorMessage(body: unknown, statusText: string): string {
  if (typeof body === "string") return nonEmpty(body.trim().slice(0, MAX_TEXT_MESSAGE)) ?? statusText;
  if (typeof body !== "object" || body === null || Array.isArray(body)) return statusText;
  // Boundary: an error body is whatever the server sent, so this shape is a
  // claim narrowed by hand below, not something parsed.
  const { error, message, detail } = body as { error?: unknown; message?: unknown; detail?: unknown };
  const nested = typeof error === "object" && error !== null ? (error as { message?: unknown }).message : error;
  return (
    nonEmpty(typeof nested === "string" ? nested : undefined) ??
    nonEmpty(typeof message === "string" ? message : undefined) ??
    nonEmpty(typeof detail === "string" ? detail : undefined) ??
    statusText
  );
}
