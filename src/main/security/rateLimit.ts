/**
 * Unlock throttling (plan §7.5): after 5 consecutive failures the delay
 * grows 5 s → 10 s → 30 s → 60 s → 120 s → 300 s (max). Persisted
 * timestamps are sanity-checked: a future timestamp is treated as now.
 */
const BACKOFF_MS = [5_000, 10_000, 30_000, 60_000, 120_000, 300_000] as const;
export const FREE_ATTEMPTS = 5;

export function backoffMs(consecutiveFailures: number): number {
  if (consecutiveFailures < FREE_ATTEMPTS) return 0;
  const index = Math.min(consecutiveFailures - FREE_ATTEMPTS, BACKOFF_MS.length - 1);
  return BACKOFF_MS[index] ?? 300_000;
}

export function canAttempt(
  consecutiveFailures: number,
  lastFailureAtMs: number | null,
  nowMs: number,
): { allowed: true } | { allowed: false; retryInMs: number } {
  const delay = backoffMs(consecutiveFailures);
  if (delay === 0) return { allowed: true };
  const last = sanitizePersistedTimestamp(lastFailureAtMs, nowMs);
  if (last === null) return { allowed: true };
  const elapsed = Math.max(0, nowMs - last);
  if (elapsed >= delay) return { allowed: true };
  return { allowed: false, retryInMs: delay - elapsed };
}

/** A persisted timestamp in the future is treated as the current time. */
export function sanitizePersistedTimestamp(
  lastFailureAtMs: number | null,
  nowMs: number,
): number | null {
  if (lastFailureAtMs === null) return null;
  return lastFailureAtMs > nowMs ? nowMs : lastFailureAtMs;
}
