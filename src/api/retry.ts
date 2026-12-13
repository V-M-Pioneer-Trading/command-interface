import { ApiError } from "./client";

/**
 * The retry rule of the three reads from agent-service's stored copy (agent, ships, contracts): one retry, except after
 * a 503. No copy yet answers 503 with `Retry-After`; that is the service saying "not now", so the next poll of the query
 * is the next ask and nothing retries in between. Every other query keeps the app default (`retry: 1`, src/main.tsx).
 */
export const retryOnce = (failureCount: number, error: Error): boolean =>
  !(error instanceof ApiError && error.status === 503) && failureCount < 1;
