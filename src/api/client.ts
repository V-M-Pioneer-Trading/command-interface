import { nonEmpty } from "../utils/nonEmpty";
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * A write that got no answer within `WRITE_TIMEOUT_MS` (meta#345). The request may still have landed, so the message
 * says so and every mutation site refreshes its reads, never its success alerts.
 */
export class WriteTimeoutError extends Error {
  constructor() {
    super("no answer; the action may still have gone through");
  }
}

/**
 * A mutation site's `onError` calls this with the site's success refresh: a timed-out write may have landed, so its
 * reads are refreshed (never its success alerts); every other error leaves the reads alone.
 */
export function refreshIfTimedOut(err: unknown, refresh: () => unknown): void {
  if (err instanceof WriteTimeoutError) void refresh();
}

/** The one neutral note for a read of our own store that has no row yet (meta#199): not an error, the same for operator and visitor. */
export const NOT_STORED_NOTE = "Not stored yet";

/**
 * A stored read that found nothing: agent-service's copy answering 503 (no copy yet, `Retry-After`), or navigation-service or market-service
 * answering 401 on a miss with no session to fetch live. Still an `ApiError` with its status, so retry rules keyed on
 * the status hold; `QueryState` and the screens that draw an error themselves show it as a muted note instead.
 */
export class NotStoredError extends ApiError {
  constructor(status: number) {
    super(status, NOT_STORED_NOTE);
  }
}

/** Reads `read`; a rejection with `status` becomes a `NotStoredError`, every other failure passes through. */
export async function storedRead<T>(read: Promise<T>, status: 401 | 503): Promise<T> {
  try {
    return await read;
  } catch (err) {
    throw err instanceof ApiError && err.status === status ? new NotStoredError(status) : err;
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
