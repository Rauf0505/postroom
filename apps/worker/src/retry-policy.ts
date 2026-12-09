export type FailureCategory =
  | 'AUTH'
  | 'PERMISSION'
  | 'VALIDATION'
  | 'RATE_LIMIT'
  | 'PROVIDER_ERROR'
  | 'NETWORK'
  | 'UNKNOWN';

export interface FailureDecision {
  /** Must not be retried automatically. */
  terminal: boolean;
  /** The remote write may have succeeded; require reconciliation, never blind retry. */
  ambiguous: boolean;
  /** Safe to retry with backoff. */
  retryable: boolean;
  backoffSeconds: number;
}

/**
 * Maps a provider error into a retry decision.
 *
 * - AUTH / PERMISSION / VALIDATION are permanent until a human changes something.
 * - NETWORK errors and provider errors without an HTTP status are ambiguous:
 *   the request may have been received, so retrying could double-publish.
 * - RATE_LIMIT and 5xx responses are retryable with bounded backoff.
 */
export function classifyFailure(
  category: FailureCategory,
  httpStatus: number | undefined,
  attempt: number,
  retryAfterSeconds?: number,
): FailureDecision {
  const terminal = category === 'AUTH' || category === 'PERMISSION' || category === 'VALIDATION';
  const ambiguous = !terminal && (category === 'NETWORK' || category === 'UNKNOWN' || (category === 'PROVIDER_ERROR' && !httpStatus));
  const retryable = !terminal && !ambiguous;
  const exponential = Math.min(30 * Math.pow(2, Math.max(attempt - 1, 0)), 1800);
  const backoffSeconds = retryable ? Math.max(retryAfterSeconds ?? 0, exponential) : 0;
  return { terminal, ambiguous, retryable, backoffSeconds };
}
