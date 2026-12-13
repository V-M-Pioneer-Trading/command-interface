import { ApiError } from "./client";

/**
 * The app's retry rule for every query: one retry, except after a 503. A 503 is a service saying "not now"
 * (agent-service's stored copy answers it with `Retry-After` until its first reconcile; auth-service down answers it
 * too), so the next poll of the query is the next ask and nothing retries in between.
 */
export const retryOnce = (failureCount: number, error: Error): boolean =>
  !(error instanceof ApiError && error.status === 503) && failureCount < 1;
